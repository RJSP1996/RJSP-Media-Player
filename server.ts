import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();

interface VersionManifest {
  appName: string;
  author: string;
  version: string;
  displayVersion: string;
  buildKitVersion: string;
}

function readVersionManifest(): VersionManifest {
  const raw = fs.readFileSync(path.join(ROOT_DIR, 'version.json'), 'utf8');
  return JSON.parse(raw) as VersionManifest;
}

function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getBuildKitLocation() {
  const manifest = readVersionManifest();
  const displayVer = manifest.displayVersion || '1.7';
  const filename = `RJSP-Media-Player-Build-Kit-v${displayVer}-win64.zip`;
  const fullPath = path.join(ROOT_DIR, 'build-kit', filename);
  return { manifest, filename, fullPath };
}

const BUILD_KIT_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB per HTTP response (well under Cloud Run 32 MiB limit)

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Build Kit metadata endpoint (never falls through to SPA HTML)
  app.get('/api/build-kit/info', (_req, res) => {
    const { manifest, filename, fullPath } = getBuildKitLocation();
    const exists = fs.existsSync(fullPath);
    const stat = exists ? fs.statSync(fullPath) : null;
    const sizeBytes = stat?.size ?? 0;

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ready: Boolean(exists && sizeBytes > 1024 * 1024),
      filename,
      version: manifest.version,
      displayVersion: manifest.displayVersion,
      buildKitVersion: manifest.buildKitVersion,
      sizeBytes,
      sizeFormatted: formatMegabytes(sizeBytes),
      chunkSizeBytes: BUILD_KIT_CHUNK_BYTES,
      includes: [
        'Full React + Electron source code (src/, electron/)',
        'Compiled production UI bundle (dist/)',
        'Bundled Windows x64 FFmpeg 6.1 & FFprobe 6.1 codecs (bin/ffmpeg.exe, bin/ffprobe.exe)',
        'Windows Electron v35.1.5 x64 runtime & DLLs (electron.exe, ffmpeg.dll, libEGL.dll, libGLESv2.dll, d3dcompiler_47.dll, vk_swiftshader.dll, vulkan-1.dll)',
        'Multi-resolution 3D Windows icon (icon.ico + 16–256px PNGs)',
        'NSIS v3.10 installer compiler with optional Default Video & Audio Player setup & rcedit-x64.exe',
        '1-click offline installer builder (BUILD-INSTALLER.bat)',
      ],
    });
  });

  // Chunked binary slice route (used by authenticated same-origin fetch() inside AI Studio iframe)
  app.get('/api/build-kit/chunk', async (req, res) => {
    const { fullPath } = getBuildKitLocation();
    if (!fs.existsSync(fullPath)) {
      res.status(503).json({ error: 'Build Kit archive has not been packaged yet.' });
      return;
    }

    const stat = fs.statSync(fullPath);
    if (stat.size < 1024 * 1024) {
      res.status(500).json({ error: 'Build Kit archive is incomplete.' });
      return;
    }

    const offset = Number(req.query.offset ?? 0);
    const requestedLength = Number(req.query.length ?? BUILD_KIT_CHUNK_BYTES);
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset >= stat.size ||
      !Number.isInteger(requestedLength) ||
      requestedLength <= 0
    ) {
      res.status(400).json({ error: 'Invalid chunk offset or length' });
      return;
    }

    const sliceLength = Math.min(requestedLength, BUILD_KIT_CHUNK_BYTES, stat.size - offset);
    const buffer = Buffer.allocUnsafe(sliceLength);
    let fh: fs.promises.FileHandle | null = null;
    try {
      fh = await fs.promises.open(fullPath, 'r');
      let totalRead = 0;
      while (totalRead < sliceLength) {
        const { bytesRead } = await fh.read(
          buffer,
          totalRead,
          sliceLength - totalRead,
          offset + totalRead
        );
        if (bytesRead === 0) break;
        totalRead += bytesRead;
      }

      const payload = totalRead === sliceLength ? buffer : buffer.subarray(0, totalRead);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(payload.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Chunk-Offset', String(offset));
      res.setHeader('X-Total-Bytes', String(stat.size));
      res.status(200).send(payload);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Chunk read failed' });
      }
    } finally {
      await fh?.close().catch(() => undefined);
    }
  });

  // Binary ZIP download route with HTTP Range support and strict binary headers
  app.get('/api/build-kit/download', (req, res) => {
    const { filename, fullPath } = getBuildKitLocation();
    if (!fs.existsSync(fullPath)) {
      res.status(503).json({
        error: 'Windows Build Kit archive has not been packaged yet. Run npm run build:kit first.',
      });
      return;
    }

    const stat = fs.statSync(fullPath);
    if (stat.size < 1024 * 1024) {
      res.status(500).json({
        error: 'Build Kit archive is incomplete. Re-run npm run build:kit.',
      });
      return;
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d+-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = Number(startStr);
      const end = endStr ? Math.min(Number(endStr), stat.size - 1) : stat.size - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= stat.size) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      const chunkLen = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(chunkLen));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(fullPath, { start, end, highWaterMark: 512 * 1024 });
      const destroyStream = () => {
        if (!stream.destroyed) stream.destroy();
      };
      stream.on('error', (err) => {
        if (!res.headersSent) {
          res.status(500).json({ error: err.message });
        } else if (!res.writableEnded) {
          res.destroy(err);
        }
      });
      req.on('close', destroyStream);
      res.on('close', destroyStream);
      stream.pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(stat.size));
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }

    const stream = fs.createReadStream(fullPath, { highWaterMark: 512 * 1024 });
    const destroyStream = () => {
      if (!stream.destroyed) stream.destroy();
    };
    stream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).json({ error: err.message });
      } else {
        res.destroy(err);
      }
    });
    req.on('close', destroyStream);
    res.on('close', destroyStream);
    stream.pipe(res);
  });

  // Guard all unknown /api/* routes from falling through to index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RJSP Media Player server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
