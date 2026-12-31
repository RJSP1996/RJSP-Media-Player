/**
 * Prepares the complete, self-contained Windows Build Kit ZIP archive:
 *  - Multi-resolution 3D Windows icon (.ico + 16..256 PNGs)
 *  - Compiled production React UI (dist/)
 *  - Electron main/preload shell + full source code (src/, electron/)
 *  - Real Windows Electron x64 runtime & DLLs (electron.exe, ffmpeg.dll, libEGL.dll, libGLESv2.dll, d3dcompiler_47.dll, vk_swiftshader.dll, etc.)
 *  - Real Windows NSIS installer compiler (makensis.exe + plugins/stubs) & rcedit-x64.exe
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';

const root = process.cwd();
const versionManifest = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8'));
const displayVersion = versionManifest.displayVersion || '1.3';
const electronVersion = '35.1.5';

const cacheDir = path.join(root, '.build-cache');
const electronCacheZip = path.join(cacheDir, `electron-v${electronVersion}-win32-x64.zip`);
const electronRuntimeDir = path.join(cacheDir, 'runtime', 'electron-win32-x64');
const nsisCacheZip = path.join(cacheDir, 'nsis-3.10.zip');
const nsisExtractDir = path.join(cacheDir, 'nsis-raw');
const nsisToolDir = path.join(cacheDir, 'tools', 'nsis');
const rceditPath = path.join(cacheDir, 'tools', 'rcedit-x64.exe');
const ffmpegCacheZip = path.join(cacheDir, 'ffmpeg-6.1-win-64.zip');
const ffprobeCacheZip = path.join(cacheDir, 'ffprobe-6.1-win-64.zip');
const binCacheDir = path.join(cacheDir, 'bin');

const outDir = path.join(root, 'build-kit');
const zipFilename = `RJSP-Media-Player-Build-Kit-v${displayVersion}-win64.zip`;
const zipPath = path.join(outDir, zipFilename);

async function downloadFile(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) {
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  console.log(`Downloading ${url}...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`Saved ${path.basename(dest)} (${(buf.length / (1024 * 1024)).toFixed(2)} MB)`);
}

function ensureUnzipped(zipFile, targetDir) {
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0) {
    return;
  }
  fs.mkdirSync(targetDir, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zipFile, '-d', targetDir], { stdio: 'inherit' });
}

async function main() {
  // 1. Ensure production UI build exists
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    throw new Error('dist/index.html missing. Run "npm run build" before prepare-build-kit.');
  }

  // 2. Generate 3D .ico and PNG assets into build/icons/
  console.log('Generating multi-resolution 3D Windows icons...');
  execFileSync(process.execPath, [path.join(root, 'scripts', 'generate-icons.mjs')], {
    stdio: 'inherit',
  });

  // 3. Acquire Windows Electron x64 runtime & DLLs
  await downloadFile(
    `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-win32-x64.zip`,
    electronCacheZip
  );
  ensureUnzipped(electronCacheZip, electronRuntimeDir);

  // 4. Acquire Windows NSIS 3.10 compiler & rcedit-x64.exe
  await downloadFile(
    'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.10/nsis-3.10.zip',
    nsisCacheZip
  );
  if (!fs.existsSync(path.join(nsisToolDir, 'makensis.exe'))) {
    ensureUnzipped(nsisCacheZip, nsisExtractDir);
    const extractedRoot = path.join(nsisExtractDir, 'nsis-3.10');
    fs.mkdirSync(path.dirname(nsisToolDir), { recursive: true });
    fs.cpSync(fs.existsSync(extractedRoot) ? extractedRoot : nsisExtractDir, nsisToolDir, {
      recursive: true,
      force: true,
    });
  }

  await downloadFile(
    'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe',
    rceditPath
  );

  // 4b. Acquire Windows x64 FFmpeg & FFprobe 6.1 binaries for universal codec playback
  await downloadFile(
    'https://github.com/ffbinaries/ffbinaries-prebuilt/releases/download/v6.1/ffmpeg-6.1-win-64.zip',
    ffmpegCacheZip
  );
  await downloadFile(
    'https://github.com/ffbinaries/ffbinaries-prebuilt/releases/download/v6.1/ffprobe-6.1-win-64.zip',
    ffprobeCacheZip
  );
  fs.mkdirSync(binCacheDir, { recursive: true });
  if (!fs.existsSync(path.join(binCacheDir, 'ffmpeg.exe'))) {
    execFileSync('unzip', ['-q', '-o', ffmpegCacheZip, '-d', binCacheDir], { stdio: 'inherit' });
  }
  if (!fs.existsSync(path.join(binCacheDir, 'ffprobe.exe'))) {
    execFileSync('unzip', ['-q', '-o', ffprobeCacheZip, '-d', binCacheDir], { stdio: 'inherit' });
  }
  if (
    !fs.existsSync(path.join(binCacheDir, 'ffmpeg.exe')) ||
    !fs.existsSync(path.join(binCacheDir, 'ffprobe.exe'))
  ) {
    throw new Error('Failed to extract ffmpeg.exe and ffprobe.exe into build cache');
  }

  // Ensure Windows scripts have clean CRLF line endings
  for (const scriptRel of [
    'scripts/build-installer.bat',
    'scripts/build-windows.bat',
    'scripts/installer.nsi',
  ]) {
    const scriptAbs = path.join(root, scriptRel);
    if (fs.existsSync(scriptAbs)) {
      const content = fs.readFileSync(scriptAbs, 'utf8').replace(/\r?\n/g, '\r\n');
      fs.writeFileSync(scriptAbs, content, 'utf8');
    }
  }

  // 5. Assemble complete Build Kit ZIP archive
  fs.mkdirSync(outDir, { recursive: true });
  const tempZipPath = `${zipPath}.tmp`;
  if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath);

  console.log(`Packaging ${zipFilename}...`);

  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(tempZipPath);
    const archive = new ZipArchive({ zlib: { level: 5 } });

    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);

    archive.pipe(output);

    const rootPrefix = `RJSP-Media-Player-Build-Kit-v${displayVersion}`;

    // Top-level project manifests & configs
    const topFiles = [
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'version.json',
      'metadata.json',
      'electron-builder.yml',
      'BUILD_WINDOWS.md',
      '.env.example',
    ];
    for (const f of topFiles) {
      const full = path.join(root, f);
      if (fs.existsSync(full)) {
        archive.file(full, { name: `${rootPrefix}/${f}` });
      }
    }

    // Source code, compiled dist, Electron main/preload, 3D icons, and build scripts
    archive.directory(path.join(root, 'src'), `${rootPrefix}/src`);
    archive.directory(path.join(root, 'dist'), `${rootPrefix}/dist`);
    archive.directory(path.join(root, 'electron'), `${rootPrefix}/electron`);
    archive.directory(path.join(root, 'build'), `${rootPrefix}/build`);
    archive.directory(path.join(root, 'scripts'), `${rootPrefix}/scripts`);

    // Windows Electron x64 Runtime + DLLs + FFmpeg/FFprobe binaries
    archive.directory(electronRuntimeDir, `${rootPrefix}/runtime/electron-win32-x64`);
    archive.directory(binCacheDir, `${rootPrefix}/bin`);

    // Windows Installer Tools (NSIS + rcedit)
    archive.directory(nsisToolDir, `${rootPrefix}/tools/nsis`);
    archive.file(rceditPath, { name: `${rootPrefix}/tools/rcedit-x64.exe` });

    // Convenience 1-click launcher at zip root
    archive.file(path.join(root, 'scripts', 'build-installer.bat'), {
      name: `${rootPrefix}/BUILD-INSTALLER.bat`,
    });

    void archive.finalize();
  });

  fs.renameSync(tempZipPath, zipPath);
  for (const entry of fs.readdirSync(outDir)) {
    if (/^RJSP-Media-Player-Build-Kit-v[\d.]+-win64\.zip$/i.test(entry) && entry !== zipFilename) {
      fs.unlinkSync(path.join(outDir, entry));
    }
  }
  const finalSize = fs.statSync(zipPath).size;
  console.log(
    `Build Kit ZIP ready: ${zipPath} (${(finalSize / (1024 * 1024)).toFixed(2)} MB / ${finalSize} bytes)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
