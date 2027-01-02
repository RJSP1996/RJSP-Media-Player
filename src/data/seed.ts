import type { AccentId, AppSettings, CloudStream, EqPreset, MediaItem } from '../types/media';

export const APP_ICON_URL = '/src/assets/images/rjsp_icon_3d_model_1798692219492.jpg';

export const ACCENT_THEMES: Record<
  AccentId,
  { label: string; accent: string; hover: string; muted: string; ring: string; text: string }
> = {
  amber: {
    label: 'Warm Amber',
    accent: '#d98a42',
    hover: '#e69b57',
    muted: 'rgba(217, 138, 66, 0.16)',
    ring: 'rgba(217, 138, 66, 0.45)',
    text: '#18191b',
  },
  steel: {
    label: 'Steel Blue',
    accent: '#5c93c4',
    hover: '#71a5d4',
    muted: 'rgba(92, 147, 196, 0.18)',
    ring: 'rgba(92, 147, 196, 0.45)',
    text: '#111418',
  },
  emerald: {
    label: 'Sage Green',
    accent: '#5aa67e',
    hover: '#6fb891',
    muted: 'rgba(90, 166, 126, 0.17)',
    ring: 'rgba(90, 166, 126, 0.45)',
    text: '#111815',
  },
  rose: {
    label: 'Muted Copper Rose',
    accent: '#c8717d',
    hover: '#d88591',
    muted: 'rgba(200, 113, 125, 0.18)',
    ring: 'rgba(200, 113, 125, 0.45)',
    text: '#191315',
  },
  slate: {
    label: 'Brushed Silver',
    accent: '#aeb5c2',
    hover: '#c4cad4',
    muted: 'rgba(174, 181, 194, 0.18)',
    ring: 'rgba(174, 181, 194, 0.45)',
    text: '#18191b',
  },
};

export const EQ_FREQUENCIES = ['60', '170', '310', '600', '1k', '3k', '6k', '12k', '14k', '16k'];

export const EQ_FREQUENCY_HZ = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Flat', preamp: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'cinema', name: 'Cinema', preamp: 1, bands: [4, 3, 1, 0, -1, 1, 2, 3, 3, 2] },
  { id: 'bass', name: 'Bass Boost', preamp: 0, bands: [6, 5, 3, 1, 0, 0, 0, 0, 0, 0] },
  { id: 'vocal', name: 'Vocal Clarity', preamp: 0, bands: [-2, -2, -1, 2, 4, 4, 2, 0, -1, -2] },
  { id: 'night', name: 'Night Mode', preamp: -1, bands: [2, 1, 0, 1, 2, 1, -1, -2, -2, -3] },
  { id: 'rock', name: 'Rock', preamp: 0, bands: [4, 3, 1, -1, -1, 1, 3, 4, 4, 3] },
  { id: 'classical', name: 'Classical', preamp: 0, bands: [3, 2, 1, 0, 0, 0, 1, 2, 3, 3] },
];

export const INITIAL_QUEUE: MediaItem[] = [];

export const INITIAL_CLOUD_STREAMS: CloudStream[] = [];

export const DEFAULT_SETTINGS: AppSettings = {
  accent: 'amber',
  lightweightMode: false,
  rememberPosition: true,
  autoCollapseDrawer: true,
  autoHideControls: false,
  hardwareAcceleration: true,
  showVisualizer: true,
  seekStepSeconds: 10,
  defaultVolumeBoost: true,
  subtitleStyle: {
    fontSize: 22,
    color: '#f8f9fb',
    bgOpacity: 0.72,
    bottomOffset: 36,
    enabled: true,
  },
};

export const SUPPORTED_FORMATS = [
  {
    group: 'Video Containers',
    formats: 'MP4, MKV, WebM, MOV, AVI, FLV, WMV, M4V, OGV, TS, MTS, M2TS, MPG, MPEG, 3GP, VOB',
    notes: 'Bundled FFmpeg/FFprobe engine in Electron live-remuxes MKV, AVI, HEVC, AC3, DTS, and RTSP seamlessly.',
  },
  {
    group: 'Audio Formats',
    formats: 'MP3, FLAC, WAV, OGG, Opus, AAC, M4A, WMA, AIFF, ALAC, AC3, DTS, AMR',
    notes: 'Web Audio API 10-band equalizer, stereo panner, and up to 200% software gain boost.',
  },
  {
    group: 'Subtitles',
    formats: 'SRT, WebVTT (.vtt), ASS, SSA, Embedded MKV/MP4 tracks',
    notes: 'Extract embedded tracks or load external subtitles with millisecond offset sync and style controls.',
  },
  {
    group: 'Cloud & Network',
    formats: 'HTTP/HTTPS direct media, Adaptive HLS (.m3u8), M3U playlists, RTSP/RTMP',
    notes: 'Built-in hls.js adaptive stream demuxer and FFmpeg RTSP/RTMP desktop streaming.',
  },
];

export const KEYBOARD_SHORTCUTS = [
  { key: 'Space', action: 'Play / Pause' },
  { key: 'S', action: 'Stop playback' },
  { key: 'M', action: 'Mute / Unmute audio' },
  { key: 'F / F11', action: 'Toggle fullscreen stage' },
  { key: 'W', action: 'Toggle Mini-Player floating mode' },
  { key: 'T', action: 'Toggle Always on Top pin' },
  { key: '← / →', action: 'Seek backward / forward (10s)' },
  { key: '↑ / ↓', action: 'Adjust volume (±5%)' },
  { key: 'Mouse Wheel', action: 'Adjust volume over video or volume area' },
  { key: 'G / H', action: 'Subtitle sync delay -50ms / +50ms' },
  { key: '[ / ]', action: 'Decrease / increase playback speed' },
  { key: 'L', action: 'Cycle repeat mode (Off / All / One)' },
  { key: 'B', action: 'Cycle audio track (multi-audio)' },
  { key: 'P', action: 'Toggle side panel drawer' },
  { key: 'N', action: 'Next track in queue' },
  { key: 'O', action: 'Open local media file' },
  { key: '?', action: 'Open keyboard shortcuts' },
];
