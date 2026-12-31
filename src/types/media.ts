export type MediaKind = 'video' | 'audio';
export type MediaSourceType = 'local' | 'stream';
export type StreamProtocol = 'Direct HTTP' | 'HLS (.m3u8)' | 'M3U Playlist' | 'RTSP / RTMP';
export type RepeatMode = 'off' | 'all' | 'one';
export type AspectRatioMode = 'auto' | '16:9' | '4:3' | '21:9' | 'fill';
export type DrawerTab = 'queue' | 'subtitles' | 'cloud' | 'audio';
export type ActiveModal = null | 'stream' | 'settings' | 'shortcuts' | 'about' | 'formats' | 'videoFx';
export type AccentId = 'amber' | 'steel' | 'emerald' | 'rose' | 'slate';

export interface MediaItem {
  id: string;
  title: string;
  subtitle?: string;
  artist?: string;
  kind: MediaKind;
  sourceType: MediaSourceType;
  url: string;
  poster?: string;
  duration: number; // seconds, 0 if unknown until loaded
  formatLabel: string; // e.g. 'MP4', 'MKV', 'FLAC', 'HLS'
  resolution?: string; // e.g. '1920×1080'
  fileSize?: string;
  isLive?: boolean;
  addedAt: number;
}

export interface SubtitleCue {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

export interface SubtitleStyle {
  fontSize: number; // 14 to 42 px
  color: string;
  bgOpacity: number; // 0 to 0.9
  bottomOffset: number; // 16 to 160 px
  enabled: boolean;
}

export interface CloudStream {
  id: string;
  name: string;
  url: string;
  protocol: StreamProtocol;
  category: string;
  kind: MediaKind;
  isLive?: boolean;
  notes?: string;
  createdAt: number;
}

export interface EqPreset {
  id: string;
  name: string;
  preamp: number; // -12 to +12 dB
  bands: number[]; // 10 bands: -12 to +12 dB
}

export interface AudioEqState {
  enabled: boolean;
  presetId: string;
  preamp: number;
  bands: number[]; // 10 bands: 60, 170, 310, 600, 1k, 3k, 6k, 12k, 14k, 16k
  stereoPan: number; // -1 to +1
}

export interface VideoEffects {
  brightness: number; // 0.5 to 1.8
  contrast: number; // 0.5 to 1.8
  saturation: number; // 0 to 2.0
  hue: number; // -180 to 180
  aspectRatio: AspectRatioMode;
  mirrorX: boolean;
  flipY: boolean;
}

export interface AppSettings {
  accent: AccentId;
  lightweightMode: boolean;
  rememberPosition: boolean;
  autoHideControls: boolean;
  hardwareAcceleration: boolean;
  showVisualizer: boolean;
  seekStepSeconds: number;
  defaultVolumeBoost: boolean;
  subtitleStyle: SubtitleStyle;
}

export interface ElectronAPI {
  isElectron: true;
  platform: string;
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
  openMediaDialog: () => Promise<Array<{ path: string; name: string; size: number }>>;
  openSubtitleDialog: () => Promise<{ name: string; content: string } | null>;
  onFileOpen: (cb: (filePaths: string[]) => void) => () => void;
  getAppVersion: () => Promise<string>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
