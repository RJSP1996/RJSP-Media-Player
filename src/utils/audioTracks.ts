import type { MediaAudioTrack } from '../types/media';

export interface NativeAudioTrack {
  id: string;
  kind: string;
  label: string;
  language: string;
  enabled: boolean;
}

export interface NativeAudioTrackList {
  length: number;
  [index: number]: NativeAudioTrack;
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

/**
 * Format raw audio channel count into concise VLC-style layout label.
 */
export function formatChannelLayout(channels?: number): string {
  if (!channels || !Number.isFinite(channels) || channels <= 0) return '';
  if (channels === 1) return 'Mono';
  if (channels === 2) return 'Stereo';
  if (channels === 6) return '5.1';
  if (channels === 8) return '7.1';
  return `${channels}ch`;
}

/**
 * Build a readable VLC-style label for an audio track.
 */
export function formatAudioTrackLabel(opts: {
  order: number;
  language?: string;
  title?: string;
  codec?: string;
  channels?: number;
  isDefault?: boolean;
}): string {
  const parts: string[] = [`Track ${opts.order}`];
  const lang = opts.language?.trim();
  const title = opts.title?.trim();
  if (lang) parts.push(lang.toUpperCase());
  if (title && title.toUpperCase() !== lang?.toUpperCase()) parts.push(title);

  const techParts: string[] = [];
  if (opts.codec?.trim()) techParts.push(opts.codec.trim().toUpperCase());
  const layout = formatChannelLayout(opts.channels);
  if (layout) techParts.push(layout);
  if (techParts.length > 0) parts.push(`(${techParts.join(' · ')})`);
  if (opts.isDefault) parts.push('Default');

  return parts.join(' · ');
}

/**
 * Choose the preferred initial audio track (flagged default, otherwise first).
 */
export function pickPreferredAudioTrack(tracks: MediaAudioTrack[]): MediaAudioTrack | null {
  if (tracks.length === 0) return null;
  return tracks.find((t) => t.isDefault) ?? tracks[0];
}

/**
 * Return the next audio track when cycling (like VLC's B shortcut).
 */
export function getNextAudioTrack(
  tracks: MediaAudioTrack[],
  activeTrackId: string | null
): MediaAudioTrack | null {
  if (tracks.length === 0) return null;
  if (tracks.length === 1) return tracks[0];
  const currentIdx = tracks.findIndex((t) => t.id === activeTrackId);
  const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % tracks.length : 0;
  return tracks[nextIdx];
}

/**
 * Access browser HTMLMediaElement.audioTracks safely where supported.
 */
export function getNativeAudioTrackList(video: HTMLVideoElement | null): NativeAudioTrackList | null {
  if (!video) return null;
  const candidate = (video as unknown as { audioTracks?: NativeAudioTrackList }).audioTracks;
  if (!candidate || typeof candidate.length !== 'number') return null;
  return candidate;
}

/**
 * Read native HTML5 video.audioTracks into normalized MediaAudioTrack items.
 */
export function readNativeAudioTracks(video: HTMLVideoElement | null): {
  tracks: MediaAudioTrack[];
  activeId: string | null;
} {
  const list = getNativeAudioTrackList(video);
  if (!list || list.length === 0) {
    return { tracks: [], activeId: null };
  }

  const tracks: MediaAudioTrack[] = [];
  let activeId: string | null = null;

  for (let i = 0; i < list.length; i++) {
    const tr = list[i];
    if (!tr) continue;
    const id = `native-audio-${tr.id || i}`;
    tracks.push({
      id,
      index: i,
      label: formatAudioTrackLabel({
        order: i + 1,
        language: tr.language || undefined,
        title: tr.label || undefined,
        isDefault: tr.kind === 'main',
      }),
      language: tr.language || undefined,
      isDefault: tr.kind === 'main',
      source: 'native',
    });
    if (tr.enabled && activeId === null) {
      activeId = id;
    }
  }

  return {
    tracks,
    activeId: activeId ?? tracks[0]?.id ?? null,
  };
}

/**
 * Switch active native HTML5 audio track (enabling target index and disabling others).
 */
export function selectNativeAudioTrack(video: HTMLVideoElement | null, targetIndex: number): boolean {
  const list = getNativeAudioTrackList(video);
  if (!list || targetIndex < 0 || targetIndex >= list.length) return false;
  for (let i = 0; i < list.length; i++) {
    const tr = list[i];
    if (tr) {
      tr.enabled = i === targetIndex;
    }
  }
  return true;
}
