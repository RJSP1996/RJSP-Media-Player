import type { ChapterMarker, MediaItem, MediaKind, RepeatMode, StreamProtocol } from '../types/media';

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'mkv',
  'webm',
  'mov',
  'avi',
  'flv',
  'wmv',
  'ogv',
  'ts',
  'mts',
  'm2ts',
  '3gp',
  'mpg',
  'mpeg',
  'divx',
  'vob',
]);

const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'wav',
  'ogg',
  'oga',
  'opus',
  'aac',
  'm4a',
  'wma',
  'aiff',
  'alac',
  'ac3',
  'dts',
  'amr',
  'mid',
]);

export const SUBTITLE_EXTENSIONS = new Set(['srt', 'vtt', 'ass', 'ssa']);

/**
 * Extract lowercase file extension from filename or URL path.
 */
export function getExtension(pathOrUrl: string): string {
  const withoutQuery = pathOrUrl.split('?')[0].split('#')[0];
  const lastSegment = withoutQuery.split(/[/\\]/).pop() ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === lastSegment.length - 1) return '';
  return lastSegment.slice(dotIdx + 1).toLowerCase();
}

/**
 * Clean display title from filename or URL.
 */
export function deriveTitleFromSource(pathOrUrl: string): string {
  const withoutQuery = pathOrUrl.split('?')[0].split('#')[0];
  const lastSegment = decodeURIComponent(withoutQuery.split(/[/\\]/).pop() ?? 'Untitled Media');
  const dotIdx = lastSegment.lastIndexOf('.');
  const base = dotIdx > 0 ? lastSegment.slice(0, dotIdx) : lastSegment;
  return base.replace(/[._-]+/g, ' ').trim() || 'Untitled Media';
}

/**
 * Detect whether a source filename/URL is video or audio.
 */
export function detectMediaKind(pathOrUrl: string, mimeType = ''): MediaKind {
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  const ext = getExtension(pathOrUrl);
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio';
  return 'video';
}

/**
 * Return concise uppercase format label for unboxed metadata.
 */
export function getFormatLabel(pathOrUrl: string, mimeType = ''): string {
  const ext = getExtension(pathOrUrl);
  if (ext === 'm3u8') return 'HLS';
  if (ext === 'm3u') return 'M3U';
  if (ext && (VIDEO_EXTENSIONS.has(ext) || AUDIO_EXTENSIONS.has(ext))) {
    return ext.toUpperCase();
  }
  if (/^rtsp:\/\//i.test(pathOrUrl)) return 'RTSP';
  if (/^rtmp:\/\//i.test(pathOrUrl)) return 'RTMP';
  if (mimeType.includes('/')) {
    return mimeType.split('/')[1].split(';')[0].toUpperCase();
  }
  return 'STREAM';
}

/**
 * Validate and classify a cloud/network stream URL.
 */
export function validateStreamUrl(rawUrl: string): {
  valid: boolean;
  error?: string;
  normalizedUrl: string;
  protocol: StreamProtocol;
  isLiveHint: boolean;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Enter a stream URL to connect.',
      normalizedUrl: '',
      protocol: 'Direct HTTP',
      isLiveHint: false,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Enter a valid URL starting with https://, http://, rtsp://, or rtmp://.',
      normalizedUrl: trimmed,
      protocol: 'Direct HTTP',
      isLiveHint: false,
    };
  }

  const allowed = new Set(['http:', 'https:', 'rtsp:', 'rtmp:']);
  if (!allowed.has(parsed.protocol)) {
    return {
      valid: false,
      error: `Unsupported protocol "${parsed.protocol}". Use http, https, rtsp, or rtmp.`,
      normalizedUrl: trimmed,
      protocol: 'Direct HTTP',
      isLiveHint: false,
    };
  }

  if (parsed.protocol === 'rtsp:' || parsed.protocol === 'rtmp:') {
    return {
      valid: true,
      normalizedUrl: trimmed,
      protocol: 'RTSP / RTMP',
      isLiveHint: true,
    };
  }

  const ext = getExtension(trimmed);
  if (ext === 'm3u8' || /m3u8/i.test(trimmed)) {
    return {
      valid: true,
      normalizedUrl: trimmed,
      protocol: 'HLS (.m3u8)',
      isLiveHint: /live|radio|stream/i.test(trimmed),
    };
  }

  if (ext === 'm3u') {
    return {
      valid: true,
      normalizedUrl: trimmed,
      protocol: 'M3U Playlist',
      isLiveHint: false,
    };
  }

  return {
    valid: true,
    normalizedUrl: trimmed,
    protocol: 'Direct HTTP',
    isLiveHint: false,
  };
}

export interface ParsedM3uEntry {
  title: string;
  url: string;
  duration: number;
}

/**
 * Parse simple M3U / EXTINF playlist text into playable entries.
 */
export function parseM3uPlaylist(raw: string): ParsedM3uEntry[] {
  const lines = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const entries: ParsedM3uEntry[] = [];
  let pendingTitle = '';
  let pendingDuration = 0;

  for (const line of lines) {
    if (line.startsWith('#EXTINF:')) {
      const info = line.slice('#EXTINF:'.length);
      const commaIdx = info.indexOf(',');
      if (commaIdx !== -1) {
        const durNum = Number(info.slice(0, commaIdx).split(/\s+/)[0]);
        pendingDuration = Number.isFinite(durNum) && durNum > 0 ? durNum : 0;
        pendingTitle = info.slice(commaIdx + 1).trim();
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    if (/^https?:\/\//i.test(line) || /^rtsp:\/\//i.test(line) || /^rtmp:\/\//i.test(line)) {
      entries.push({
        title: pendingTitle || deriveTitleFromSource(line),
        url: line,
        duration: pendingDuration,
      });
      pendingTitle = '';
      pendingDuration = 0;
    }
  }

  return entries;
}

/**
 * Format duration in seconds to MM:SS or H:MM:SS.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Format byte count into concise human-readable file size.
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let unitIdx = 0;
  while (val >= 1024 && unitIdx < units.length - 1) {
    val /= 1024;
    unitIdx += 1;
  }
  return `${val.toFixed(val >= 100 || unitIdx === 0 ? 0 : 1)} ${units[unitIdx]}`;
}

/**
 * Compute next queue index respecting repeat and shuffle flags.
 */
export function getNextQueueIndex(
  currentIndex: number,
  queueLength: number,
  repeat: RepeatMode,
  shuffle: boolean,
  randomValue = Math.random()
): number {
  if (queueLength <= 0) return -1;
  if (repeat === 'one') return currentIndex;
  if (shuffle && queueLength > 1) {
    let pick = Math.floor(randomValue * (queueLength - 1));
    if (pick >= currentIndex) pick += 1;
    return Math.max(0, Math.min(queueLength - 1, pick));
  }
  if (currentIndex + 1 < queueLength) return currentIndex + 1;
  return repeat === 'all' ? 0 : -1;
}

/**
 * Determine whether playback should jump back to A-loop start.
 */
export function shouldLoopAB(
  currentTime: number,
  loopA: number | null,
  loopB: number | null
): boolean {
  if (loopA === null || loopB === null) return false;
  if (loopB <= loopA + 0.1) return false;
  return currentTime >= loopB;
}

/**
 * Immutable queue item reordering for drag-and-drop and keyboard move controls.
 */
export function reorderQueue<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Build a stable key for resume timestamps across restarts (handles ephemeral blob URLs cleanly).
 */
export function getMediaResumeKey(
  item: Pick<MediaItem, 'sourceType' | 'url' | 'nativePath' | 'title' | 'fileSize'>
): string {
  if (item.nativePath) return `path:${item.nativePath.toLowerCase()}`;
  if (item.url && !item.url.startsWith('blob:')) return `url:${item.url}`;
  return `local:${item.title.toLowerCase()}|${item.fileSize || '0'}`;
}

/**
 * Find the active chapter containing the given playback position in seconds.
 */
export function findActiveChapter(
  chapters: ChapterMarker[],
  timeSeconds: number
): ChapterMarker | null {
  if (!chapters || chapters.length === 0 || !Number.isFinite(timeSeconds)) return null;
  for (let i = chapters.length - 1; i >= 0; i--) {
    if (timeSeconds >= chapters[i].startTime - 0.05) {
      return chapters[i];
    }
  }
  return chapters[0] ?? null;
}

/**
 * Filter restored queue items, dropping expired browser blob: URLs that cannot survive reloads.
 */
export function sanitizePersistedQueue(raw: unknown): MediaItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is MediaItem => {
    if (!entry || typeof entry !== 'object') return false;
    const item = entry as Partial<MediaItem>;
    if (typeof item.id !== 'string' || typeof item.url !== 'string' || typeof item.title !== 'string') {
      return false;
    }
    if (item.url.startsWith('blob:')) return false;
    return true;
  });
}

/**
 * Determine whether HTML5 <video> should request crossOrigin="anonymous"
 * (required for Web Audio EQ/visualizer on loopback/blob/same-origin sources,
 * but omitted on arbitrary third-party HTTP streams that lack CORS headers).
 */
export function shouldUseCorsForSource(
  rawUrl: string,
  hasNativePath = false,
  currentOrigin = ''
): boolean {
  if (hasNativePath) return true;
  const trimmed = rawUrl.trim();
  if (!trimmed || /^(blob:|data:|file:)/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed, currentOrigin || 'http://localhost');
    if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
      return true;
    }
    if (currentOrigin && parsed.origin === currentOrigin) {
      return true;
    }
  } catch {
    // Non-URL path falls back to non-CORS
  }
  return false;
}

