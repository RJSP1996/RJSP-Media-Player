import type { SubtitleCue } from '../types/media';

/**
 * Parse a timestamp string from SRT ("00:01:23,456"), VTT ("00:01:23.456" or "01:23.456"),
 * or ASS ("0:01:23.45") into integer milliseconds.
 */
export function parseTimestampToMs(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length < 2 || parts.length > 3) {
    return NaN;
  }

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    minutes < 0 ||
    seconds < 0
  ) {
    return NaN;
  }

  return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
}

/**
 * Format milliseconds into SRT or VTT timestamp string.
 */
export function formatMsToTimestamp(ms: number, format: 'srt' | 'vtt' = 'srt'): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  const sep = format === 'srt' ? ',' : '.';

  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0') +
    ':' +
    String(seconds).padStart(2, '0') +
    sep +
    String(millis).padStart(3, '0')
  );
}

/**
 * Compact display timestamp for subtitle sync lists (e.g. "01:12.400").
 */
export function formatCueShortTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const tenths = Math.floor((clamped % 1000) / 100);

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

/**
 * Strip HTML/ASS formatting tags from cue text while preserving line breaks.
 */
export function stripCueFormatting(text: string): string {
  return text
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

/**
 * Parse SRT or WebVTT content into normalized SubtitleCue[].
 */
export function parseSrtOrVtt(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    // Skip WEBVTT headers / NOTE / STYLE blocks
    const first = lines[0].trim();
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    const timingIdx = lines.findIndex((line) => line.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const [startRaw, endRest] = timingLine.split('-->');
    if (!startRaw || !endRest) continue;

    const endRaw = endRest.trim().split(/\s+/)[0];
    const startMs = parseTimestampToMs(startRaw);
    const endMs = parseTimestampToMs(endRaw);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      continue;
    }

    const text = stripCueFormatting(lines.slice(timingIdx + 1).join('\n'));
    if (!text) continue;

    cues.push({
      id: `cue-${cues.length + 1}-${startMs}`,
      index: cues.length + 1,
      startMs,
      endMs,
      text,
    });
  }

  return cues.sort((a, b) => a.startMs - b.startMs).map((cue, idx) => ({
    ...cue,
    index: idx + 1,
  }));
}

/**
 * Parse ASS / SSA subtitle files by reading Dialogue lines.
 */
export function parseAss(raw: string): SubtitleCue[] {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const cues: SubtitleCue[] = [];

  for (const line of lines) {
    if (!line.startsWith('Dialogue:')) continue;
    const payload = line.slice('Dialogue:'.length);
    // Standard ASS Dialogue has 9 commas before the text body
    const parts = payload.split(',');
    if (parts.length < 10) continue;

    const startMs = parseTimestampToMs(parts[1]);
    const endMs = parseTimestampToMs(parts[2]);
    const text = stripCueFormatting(parts.slice(9).join(','));

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || !text) {
      continue;
    }

    cues.push({
      id: `ass-${cues.length + 1}-${startMs}`,
      index: cues.length + 1,
      startMs,
      endMs,
      text,
    });
  }

  return cues.sort((a, b) => a.startMs - b.startMs).map((cue, idx) => ({
    ...cue,
    index: idx + 1,
  }));
}

/**
 * Detect subtitle file format and parse accordingly.
 */
export function parseSubtitleText(raw: string, filename = ''): SubtitleCue[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.ass') || lower.endsWith('.ssa') || /^\[Script Info\]/im.test(raw)) {
    return parseAss(raw);
  }
  return parseSrtOrVtt(raw);
}

/**
 * Apply a constant time offset (ms) to cues. Positive offset delays subtitles;
 * negative offset shows them earlier. Start/end are clamped >= 0.
 */
export function shiftSubtitleCue(cue: SubtitleCue, offsetMs: number): SubtitleCue {
  const duration = Math.max(100, cue.endMs - cue.startMs);
  const startMs = Math.max(0, Math.round(cue.startMs + offsetMs));
  const endMs = Math.max(startMs + 100, Math.round(cue.endMs + offsetMs));
  // Preserve original duration when start wasn't clamped to 0
  return {
    ...cue,
    startMs,
    endMs: cue.startMs + offsetMs >= 0 ? endMs : startMs + duration,
  };
}

/**
 * Compute offsetMs needed so that a given cue starts at actualTimeMs.
 */
export function calculateSyncOffsetMs(cueStartMs: number, actualTimeMs: number): number {
  return Math.round(actualTimeMs - cueStartMs);
}

/**
 * Find the currently active subtitle cue given playback time in seconds and offsetMs.
 * Positive offsetMs means subtitles appear later (so we look earlier in raw cue timeline).
 */
export function findActiveCue(
  cues: SubtitleCue[],
  currentTimeSeconds: number,
  offsetMs: number
): SubtitleCue | null {
  if (cues.length === 0) return null;
  const targetMs = currentTimeSeconds * 1000 - offsetMs;

  // Binary search for fast O(log n) lookup even on 3000+ cue feature films
  let low = 0;
  let high = cues.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const cue = cues[mid];
    if (targetMs < cue.startMs) {
      high = mid - 1;
    } else if (targetMs > cue.endMs) {
      low = mid + 1;
    } else {
      return cue;
    }
  }
  return null;
}

/**
 * Serialize cues back to SRT format with the current offset baked in.
 */
export function serializeSrt(cues: SubtitleCue[], offsetMs = 0): string {
  return cues
    .map((cue, idx) => {
      const shifted = shiftSubtitleCue(cue, offsetMs);
      return `${idx + 1}\n${formatMsToTimestamp(shifted.startMs, 'srt')} --> ${formatMsToTimestamp(
        shifted.endMs,
        'srt'
      )}\n${shifted.text}`;
    })
    .join('\n\n')
    .concat('\n');
}

/**
 * Serialize cues back to WebVTT format with the current offset baked in.
 */
export function serializeVtt(cues: SubtitleCue[], offsetMs = 0): string {
  const body = cues
    .map((cue) => {
      const shifted = shiftSubtitleCue(cue, offsetMs);
      return `${formatMsToTimestamp(shifted.startMs, 'vtt')} --> ${formatMsToTimestamp(
        shifted.endMs,
        'vtt'
      )}\n${shifted.text}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}
