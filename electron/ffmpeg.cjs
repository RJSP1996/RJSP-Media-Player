/**
 * RJSP Media Player — Embedded FFmpeg / FFprobe Remux & Local Media Server
 * Made by: (RJSP) Rodney Jan S. Parian
 *
 * Serves:
 *  1) Direct HTTP Byte-Range streams (/media) for local HTML5-compatible files
 *     with Access-Control-Allow-Origin: * (required when UI runs on rjsp-app://).
 *  2) Live FFmpeg remuxed/transcoded fragmented MP4 streams (/stream) for
 *     MKV, AVI, FLV, WMV, TS, HEVC, AC3, DTS, multi-track audio, and RTSP/RTMP.
 */

const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const NATIVE_HTML5_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1', 'theora']);
const NATIVE_HTML5_AUDIO_CODECS = new Set([
  'aac',
  'mp3',
  'opus',
  'vorbis',
  'flac',
  'pcm_s16le',
  'pcm_u8',
  'pcm_f32le',
]);
const NATIVE_HTML5_CONTAINERS = new Set([
  'mp4',
  'm4v',
  'webm',
  'mp3',
  'wav',
  'ogg',
  'oga',
  'opus',
  'm4a',
  'aac',
  'flac',
]);

const MEDIA_MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/webm',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
};

function resolveBinary(name) {
  const exeName = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    path.join(__dirname, '..', 'bin', exeName),
    path.join(process.resourcesPath || '', 'bin', exeName),
    path.join(__dirname, '..', 'tools', 'ffmpeg', exeName),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

class FfmpegEngine {
  constructor() {
    this.ffmpegPath = resolveBinary('ffmpeg');
    this.ffprobePath = resolveBinary('ffprobe');
    this.secret = crypto.randomBytes(24).toString('hex');
    this.port = 0;
    this.server = null;
    this.activeProcesses = new Set();
    this.activeRemuxEntry = null;
    this.remuxRequestSeq = 0;
    this.probeCache = new Map();
  }

  isAvailable() {
    return Boolean(this.ffmpegPath && this.ffprobePath);
  }

  async ensureServer() {
    if (this.server && this.port > 0) return this.port;

    await new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.handleRequest(req, res));
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        this.server = srv;
        resolve();
      });
    });

    return this.port;
  }

  shutdown() {
    for (const proc of this.activeProcesses) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }
    this.activeProcesses.clear();
    this.activeRemuxEntry = null;
    if (this.server) {
      try {
        this.server.close();
      } catch {
        // Ignore
      }
      this.server = null;
      this.port = 0;
    }
  }

  validateLocalOrStreamSource(source) {
    if (!source || typeof source !== 'string') return null;
    const trimmed = source.trim();
    if (/^(https?|rtsp|rtmp):\/\//i.test(trimmed)) return trimmed;
    if (/^file:\/\//i.test(trimmed)) {
      try {
        const url = new URL(trimmed);
        let filePath = decodeURIComponent(url.pathname);
        if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(filePath)) {
          filePath = filePath.slice(1);
        }
        return fs.existsSync(filePath) ? filePath : null;
      } catch {
        return null;
      }
    }
    return fs.existsSync(trimmed) ? trimmed : null;
  }

  validateLocalFile(source) {
    const resolved = this.validateLocalOrStreamSource(source);
    if (!resolved || /^(https?|rtsp|rtmp):\/\//i.test(resolved)) return null;
    return fs.existsSync(resolved) && fs.statSync(resolved).isFile() ? resolved : null;
  }

  async getDirectMediaUrl(rawSource) {
    const filePath = this.validateLocalFile(rawSource);
    if (!filePath) return null;
    const port = await this.ensureServer();
    if (!port) return null;

    const params = new URLSearchParams({
      token: this.secret,
      src: filePath,
    });
    return `http://127.0.0.1:${port}/media?${params.toString()}`;
  }

  getTranscodeThreadCount() {
    const cpuCount = Array.isArray(os.cpus()) ? os.cpus().length : 4;
    return Math.max(1, Math.min(6, Math.ceil(cpuCount * 0.65)));
  }

  async probeMedia(rawSource) {
    const source = this.validateLocalOrStreamSource(rawSource);
    if (!source || !this.ffprobePath) return null;

    let mtimeMs = 0;
    const isRemote = /^(https?|rtsp|rtmp):\/\//i.test(source);
    if (!isRemote) {
      try {
        mtimeMs = fs.statSync(source).mtimeMs;
      } catch {
        return null;
      }
    }

    const cached = this.probeCache.get(source);
    if (cached && cached.mtimeMs === mtimeMs && Date.now() - cached.cachedAt < 5 * 60 * 1000) {
      return cached.result;
    }

    return new Promise((resolve) => {
      execFile(
        this.ffprobePath,
        [
          '-v',
          'quiet',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          '-show_chapters',
          source,
        ],
        { maxBuffer: 8 * 1024 * 1024, timeout: 15000 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          try {
            const parsed = JSON.parse(stdout);
            const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
            const chaptersRaw = Array.isArray(parsed.chapters) ? parsed.chapters : [];
            const format = parsed.format || {};

            const videoStream = streams.find(
              (s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1
            );
            const audioStreams = streams.filter((s) => s.codec_type === 'audio');
            const subStreams = streams.filter((s) => s.codec_type === 'subtitle');

            const ext = path.extname(source).replace('.', '').toLowerCase();
            const isRemoteStream = /^(rtsp|rtmp):\/\//i.test(source);
            const videoCodec = String(videoStream?.codec_name || '').toLowerCase();
            const videoPixFmt = String(videoStream?.pix_fmt || '').toLowerCase();
            const isHighBitDepth = /(10|12|14|16)(le|be)?$/i.test(videoPixFmt);
            const primaryAudioCodec = String(audioStreams[0]?.codec_name || '').toLowerCase();

            const videoNeedsTranscode =
              Boolean(videoStream) &&
              (!NATIVE_HTML5_VIDEO_CODECS.has(videoCodec) || isHighBitDepth);
            const audioNeedsTranscode =
              Boolean(primaryAudioCodec) && !NATIVE_HTML5_AUDIO_CODECS.has(primaryAudioCodec);
            const isNativeWebmInMkv =
              ext === 'mkv' &&
              !isHighBitDepth &&
              ['vp8', 'vp9', 'av1', 'theora'].includes(videoCodec) &&
              (!primaryAudioCodec || ['opus', 'vorbis', 'flac', 'mp3'].includes(primaryAudioCodec));
            const containerNeedsRemux =
              isRemoteStream ||
              (ext !== '' && !NATIVE_HTML5_CONTAINERS.has(ext) && !isNativeWebmInMkv);

            const needsRemux =
              Boolean(this.ffmpegPath) &&
              (isRemoteStream ||
                videoNeedsTranscode ||
                audioNeedsTranscode ||
                containerNeedsRemux ||
                audioStreams.length > 1);

            const formatChannelLayout = (channels) => {
              if (typeof channels !== 'number' || channels <= 0) return '';
              if (channels === 1) return 'Mono';
              if (channels === 2) return 'Stereo';
              if (channels === 6) return '5.1';
              if (channels === 8) return '7.1';
              return `${channels}ch`;
            };

            const audioTracks = audioStreams.map((s, idx) => {
              const lang = s.tags?.language ? String(s.tags.language).toUpperCase() : '';
              const title = s.tags?.title ? String(s.tags.title) : '';
              const codec = s.codec_name ? String(s.codec_name).toUpperCase() : 'AUDIO';
              const channels = typeof s.channels === 'number' ? s.channels : undefined;
              const layout = formatChannelLayout(channels);
              const isDefault = s.disposition?.default === 1;
              const parts = [`Track ${idx + 1}`];
              if (lang) parts.push(lang);
              if (title && title.toUpperCase() !== lang) parts.push(title);
              parts.push(`(${layout ? `${codec} · ${layout}` : codec})`);
              if (isDefault) parts.push('Default');
              return {
                id: `audio-${s.index}`,
                index: s.index,
                label: parts.join(' · '),
                language: lang || undefined,
                codec: codec.toLowerCase(),
                channels,
                isDefault,
                source: 'ffmpeg',
              };
            });

            const subtitleTracks = subStreams.map((s, idx) => {
              const lang = s.tags?.language ? String(s.tags.language).toUpperCase() : '';
              const title = s.tags?.title ? String(s.tags.title) : '';
              const codec = s.codec_name ? String(s.codec_name).toUpperCase() : 'SUB';
              const parts = [`Subtitle ${idx + 1}`];
              if (lang) parts.push(lang);
              if (title) parts.push(title);
              parts.push(`(${codec})`);
              return {
                id: `emb-sub-${s.index}`,
                index: s.index,
                label: parts.join(' · '),
                language: lang || undefined,
                codec,
                source: 'embedded',
              };
            });

            const chapters = chaptersRaw.map((ch, idx) => ({
              id: `ch-${ch.id ?? idx}`,
              index: idx + 1,
              title: ch.tags?.title ? String(ch.tags.title) : `Chapter ${idx + 1}`,
              startTime: Number(ch.start_time) || 0,
              endTime: Number(ch.end_time) || 0,
            }));

            const result = {
              duration: Number(format.duration) || 0,
              width: typeof videoStream?.width === 'number' ? videoStream.width : undefined,
              height: typeof videoStream?.height === 'number' ? videoStream.height : undefined,
              videoCodec: videoCodec || undefined,
              isHighBitDepth,
              audioCodec: primaryAudioCodec || undefined,
              needsRemux,
              audioTracks,
              subtitleTracks,
              chapters,
            };

            if (this.probeCache.size >= 64) {
              const firstKey = this.probeCache.keys().next().value;
              if (firstKey) this.probeCache.delete(firstKey);
            }
            this.probeCache.set(source, { mtimeMs, cachedAt: Date.now(), result });
            resolve(result);
          } catch {
            resolve(null);
          }
        }
      );
    });
  }

  async getRemuxUrl(opts) {
    if (!this.ffmpegPath) return null;
    const port = await this.ensureServer();
    if (!port) return null;
    const source = this.validateLocalOrStreamSource(opts.source);
    if (!source) return null;

    const params = new URLSearchParams({
      token: this.secret,
      src: source,
      start: String(Math.max(0, Number(opts.startSeconds) || 0)),
      kind: opts.kind === 'audio' ? 'audio' : 'video',
    });
    if (typeof opts.audioStreamIndex === 'number' && Number.isInteger(opts.audioStreamIndex)) {
      params.set('audio', String(opts.audioStreamIndex));
    }
    return `http://127.0.0.1:${port}/stream?${params.toString()}`;
  }

  async extractSubtitleSrt(rawSource, streamIndex) {
    const source = this.validateLocalOrStreamSource(rawSource);
    if (!source || !this.ffmpegPath || !Number.isInteger(streamIndex)) return null;

    return new Promise((resolve) => {
      execFile(
        this.ffmpegPath,
        ['-v', 'error', '-y', '-i', source, '-map', `0:${streamIndex}`, '-f', 'srt', 'pipe:1'],
        { maxBuffer: 10 * 1024 * 1024, timeout: 20000 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          resolve(stdout);
        }
      );
    });
  }

  handleDirectMedia(req, res, reqUrl) {
    const filePath = this.validateLocalFile(reqUrl.searchParams.get('src') || '');
    if (!filePath) {
      res.writeHead(404, CORS_HEADERS);
      res.end('File not found');
      return;
    }

    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MEDIA_MIME_TYPES[ext] || 'application/octet-stream';
    const rangeHeader = req.headers.range;

    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = startStr ? Number(startStr) : 0;
      const end = endStr ? Math.min(Number(endStr), totalSize - 1) : totalSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= totalSize) {
        res.writeHead(416, {
          ...CORS_HEADERS,
          'Content-Range': `bytes */${totalSize}`,
        });
        res.end();
        return;
      }

      res.writeHead(206, {
        ...CORS_HEADERS,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 512 * 1024 });
      const destroyStream = () => {
        if (!stream.destroyed) stream.destroy();
      };
      stream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      res.on('error', destroyStream);
      req.on('close', destroyStream);
      res.on('close', destroyStream);
      stream.pipe(res);
      return;
    }

    res.writeHead(200, {
      ...CORS_HEADERS,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(totalSize),
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath, { highWaterMark: 512 * 1024 });
    const destroyStream = () => {
      if (!stream.destroyed) stream.destroy();
    };
    stream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    res.on('error', destroyStream);
    req.on('close', destroyStream);
    res.on('close', destroyStream);
    stream.pipe(res);
  }

  async handleRequest(req, res) {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS);
        res.end();
        return;
      }

      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (reqUrl.searchParams.get('token') !== this.secret) {
        res.writeHead(403, CORS_HEADERS);
        res.end('Forbidden');
        return;
      }

      if (reqUrl.pathname === '/media') {
        this.handleDirectMedia(req, res, reqUrl);
        return;
      }

      if (reqUrl.pathname !== '/stream') {
        res.writeHead(404, CORS_HEADERS);
        res.end('Not found');
        return;
      }

      const source = this.validateLocalOrStreamSource(reqUrl.searchParams.get('src') || '');
      if (!source || !this.ffmpegPath) {
        res.writeHead(404, CORS_HEADERS);
        res.end('Source not found');
        return;
      }

      const startSec = Math.max(0, Number(reqUrl.searchParams.get('start') || 0));
      const kind = reqUrl.searchParams.get('kind') === 'audio' ? 'audio' : 'video';
      const audioParam = reqUrl.searchParams.get('audio');
      const reqSeq = req.method === 'HEAD' ? this.remuxRequestSeq : ++this.remuxRequestSeq;
      const probe = await this.probeMedia(source);
      if (req.method !== 'HEAD' && (reqSeq !== this.remuxRequestSeq || req.destroyed || res.destroyed)) {
        if (!res.writableEnded) res.end();
        return;
      }

      const isRtsp = /^rtsp:\/\//i.test(source);
      const isAudioOnly = kind === 'audio' || !probe?.videoCodec;
      const canCopyVideo =
        !isAudioOnly &&
        Boolean(probe?.videoCodec) &&
        NATIVE_HTML5_VIDEO_CODECS.has(probe.videoCodec) &&
        !probe.isHighBitDepth;

      const ext = path.extname(source).replace('.', '').toLowerCase();
      const needsGenPts = /^(avi|flv|mpg|mpeg|vob|ts|mts|m2ts|wmv)$/i.test(ext);

      const args = ['-hide_banner', '-loglevel', 'error'];
      if (isRtsp) {
        args.push('-fflags', 'nobuffer+discardcorrupt', '-rtsp_transport', 'tcp');
      } else {
        args.push(
          '-probesize',
          '768k',
          '-analyzeduration',
          '500000',
          '-fflags',
          needsGenPts ? '+genpts+discardcorrupt' : '+discardcorrupt'
        );
      }
      if (startSec > 0 && !isRtsp) {
        args.push('-ss', String(startSec));
      }
      args.push('-i', source);

      if (isAudioOnly) {
        if (audioParam !== null && /^\d+$/.test(audioParam)) {
          args.push('-map', `0:${audioParam}`);
        } else {
          args.push('-map', '0:a:0?');
        }
        args.push(
          '-vn',
          '-c:a',
          'aac',
          '-b:a',
          '256k',
          '-af',
          'aresample=async=1:min_hard_comp=0.100000',
          '-avoid_negative_ts',
          'make_zero',
          '-muxdelay',
          '0',
          '-muxpreload',
          '0',
          '-frag_duration',
          '250000',
          '-flush_packets',
          '1',
          '-movflags',
          'frag_keyframe+empty_moov+default_base_moof',
          '-f',
          'mp4',
          'pipe:1'
        );
        res.writeHead(200, {
          ...CORS_HEADERS,
          'Content-Type': 'audio/mp4',
          'Cache-Control': 'no-store',
        });
      } else {
        args.push('-map', '0:v:0?');
        if (audioParam !== null && /^\d+$/.test(audioParam)) {
          args.push('-map', `0:${audioParam}`);
        } else {
          args.push('-map', '0:a:0?');
        }

        if (canCopyVideo) {
          args.push('-c:v', 'copy');
        } else {
          args.push(
            '-threads',
            String(this.getTranscodeThreadCount()),
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-tune',
            'zerolatency',
            '-crf',
            '21',
            '-g',
            '24',
            '-keyint_min',
            '24',
            '-maxrate',
            '8M',
            '-bufsize',
            '8M',
            '-pix_fmt',
            'yuv420p'
          );
        }

        const selectedTrack =
          audioParam !== null && /^\d+$/.test(audioParam)
            ? probe?.audioTracks?.find((t) => String(t.index) === audioParam)
            : probe?.audioTracks?.[0];
        const selectedAudioCodec = String(
          selectedTrack?.codec || probe?.audioCodec || ''
        ).toLowerCase();
        const canCopyAudio = selectedAudioCodec === 'aac';
        if (canCopyAudio) {
          args.push('-c:a', 'copy');
        } else {
          args.push(
            '-c:a',
            'aac',
            '-ac',
            '2',
            '-b:a',
            '192k',
            '-af',
            'aresample=async=1:min_hard_comp=0.100000'
          );
        }

        // 200ms fragment flush ensures fMP4 moof chunks stream promptly after seek without waiting a full GOP
        args.push(
          '-avoid_negative_ts',
          'make_zero',
          '-muxdelay',
          '0',
          '-muxpreload',
          '0',
          '-frag_duration',
          '200000',
          '-flush_packets',
          '1',
          '-movflags',
          'frag_keyframe+empty_moov+default_base_moof',
          '-f',
          'mp4',
          'pipe:1'
        );

        res.writeHead(200, {
          ...CORS_HEADERS,
          'Content-Type': 'video/mp4',
          'Cache-Control': 'no-store',
        });
      }

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      // Immediately abort any prior remux process so rapid forward seeks never pile up FFmpeg workers
      if (this.activeRemuxEntry) {
        const prev = this.activeRemuxEntry;
        this.activeRemuxEntry = null;
        this.activeProcesses.delete(prev.proc);
        try {
          prev.proc.stdout?.unpipe(prev.res);
        } catch {
          // Ignore
        }
        if (!prev.proc.killed) {
          try {
            prev.proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
        }
        if (!prev.res.destroyed) {
          try {
            prev.res.destroy();
          } catch {
            // Ignore
          }
        }
      }

      // Ignore stdin and stderr so an unread stderr buffer can never stall FFmpeg mid-playback
      const proc = spawn(this.ffmpegPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const entry = { proc, res };
      this.activeRemuxEntry = entry;
      this.activeProcesses.add(proc);

      proc.stdout.pipe(res);

      const cleanup = () => {
        if (this.activeRemuxEntry === entry) {
          this.activeRemuxEntry = null;
        }
        this.activeProcesses.delete(proc);
        try {
          proc.stdout?.unpipe(res);
        } catch {
          // Ignore
        }
        if (!proc.killed) {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
        }
      };

      proc.stdout.on('error', cleanup);
      res.on('error', cleanup);
      req.on('close', cleanup);
      res.on('close', cleanup);
      proc.on('exit', () => {
        if (this.activeRemuxEntry === entry) {
          this.activeRemuxEntry = null;
        }
        this.activeProcesses.delete(proc);
        if (!res.writableEnded) res.end();
      });
      proc.on('error', () => {
        cleanup();
        if (!res.headersSent) res.writeHead(500, CORS_HEADERS);
        if (!res.writableEnded) res.end();
      });
    } catch {
      if (!res.headersSent) res.writeHead(500, CORS_HEADERS);
      if (!res.writableEnded) res.end();
    }
  }
}

module.exports = { FfmpegEngine };
