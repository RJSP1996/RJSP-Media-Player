/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { TitleBar } from './components/TitleBar';
import { PlayerStage } from './components/PlayerStage';
import { ControlBar } from './components/ControlBar';
import { SidePanel } from './components/SidePanel';
import { Modals, type BuildKitInfoResponse } from './components/Modals';
import { isEqProcessingActive, useAudioEngine } from './hooks/useAudioEngine';
import { useDisplayAdapt } from './hooks/useDisplayAdapt';
import {
  ACCENT_THEMES,
  DEFAULT_SETTINGS,
  EQ_PRESETS,
  INITIAL_CLOUD_STREAMS,
  INITIAL_QUEUE,
} from './data/seed';
import {
  deriveTitleFromSource,
  detectMediaKind,
  findActiveChapter,
  formatDuration,
  formatFileSize,
  getExtension,
  getFormatLabel,
  getNextQueueIndex,
  parseM3uPlaylist,
  reorderQueue,
  shouldLoopAB,
  shouldUseCorsForSource,
  SUBTITLE_EXTENSIONS,
} from './utils/playlist';
import {
  getResumeTimeForItem,
  loadPersistedQueueState,
  loadResumeMap,
  savePersistedQueueState,
  saveResumeMap,
  upsertResumeEntry,
} from './utils/persistence';
import {
  calculateSyncOffsetMs,
  findActiveCue,
  parseSubtitleText,
  serializeSrt,
  serializeVtt,
} from './utils/subtitles';
import {
  formatAudioTrackLabel,
  getNativeAudioTrackList,
  getNextAudioTrack,
  pickPreferredAudioTrack,
  readNativeAudioTracks,
  selectNativeAudioTrack,
} from './utils/audioTracks';
import type {
  ActiveModal,
  AppSettings,
  AudioEqState,
  ChapterMarker,
  CloudStream,
  DrawerTab,
  MediaAudioTrack,
  MediaItem,
  MediaSubtitleTrack,
  RepeatMode,
  ResumeEntry,
  StageOsdState,
  SubtitleCue,
  SubtitleStyle,
  VideoEffects,
} from './types/media';

const STORAGE_KEYS = {
  settings: 'rjsp_player_settings_v1',
  streams: 'rjsp_player_streams_v1',
  eq: 'rjsp_player_eq_v1',
};

const DEFAULT_EQ: AudioEqState = {
  enabled: true,
  presetId: 'flat',
  preamp: 0,
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  stereoPan: 0,
};

const DEFAULT_VIDEO_FX: VideoEffects = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  hue: 0,
  aspectRatio: 'auto',
  mirrorX: false,
  flipY: false,
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

const LEGACY_SAMPLE_STREAM_IDS = new Set([
  'stream-bbb-hls',
  'stream-sintel-mp4',
  'stream-tears-mp4',
  'stream-w3c-mp3',
]);

function loadStreams(): CloudStream[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.streams);
    if (!raw) return INITIAL_CLOUD_STREAMS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return INITIAL_CLOUD_STREAMS;
    return parsed.filter(
      (item): item is CloudStream =>
        Boolean(item && typeof item.id === 'string' && !LEGACY_SAMPLE_STREAM_IDS.has(item.id))
    );
  } catch {
    return INITIAL_CLOUD_STREAMS;
  }
}

function triggerDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isLocalTimeBuffered(
  video: HTMLVideoElement,
  localSeconds: number,
  endMargin = 0.25
): boolean {
  const ranges = video.buffered;
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i);
    const end = ranges.end(i);
    const effectiveMargin = dur > 0 && end >= dur - 0.25 ? 0.05 : endMargin;
    if (
      end - start > 0.25 &&
      localSeconds >= start - 0.02 &&
      localSeconds <= end - effectiveMargin
    ) {
      return true;
    }
  }
  return false;
}

export default function App() {
  const displayProfile = useDisplayAdapt();
  const isElectron = Boolean(typeof window !== 'undefined' && window.electronAPI?.isElectron);
  const showBuildKit = !isElectron;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const m3uInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const toastTimerRef = useRef<number>(0);
  const osdTimerRef = useRef<number>(0);
  const osdSeqRef = useRef<number>(1);
  const loadSeqRef = useRef<number>(0);
  const remuxSeqRef = useRef<number>(0);
  const usingRemuxRef = useRef<boolean>(false);
  const remuxOffsetRef = useRef<number>(0);
  const remuxAudioIndexRef = useRef<number | undefined>(undefined);
  const audioTracksSourceRef = useRef<'none' | 'ffmpeg' | 'hls' | 'native'>('none');
  const resumedItemIdRef = useRef<string | null>(null);
  const lastResumeWriteRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const panelHoverRef = useRef<boolean>(false);
  const autoCollapseTimerRef = useRef<number>(0);
  const fsHideTimerRef = useRef<number>(0);
  const fsPointerDownRef = useRef<boolean>(false);
  const fsLastMouseRef = useRef<{ x: number; y: number }>({ x: -1, y: -1 });
  const wheelAccumRef = useRef<number>(0);
  const wheelResetTimerRef = useRef<number>(0);
  const seekTargetRef = useRef<number | null>(null);
  const pendingDirectSeekRef = useRef<number | null>(null);
  const seekCoalesceTimerRef = useRef<number>(0);
  const remuxSeekTimerRef = useRef<number>(0);
  const bufferingTimerRef = useRef<number>(0);
  const remuxLoadingRef = useRef<boolean>(false);
  const pausedForSeekRef = useRef<boolean>(false);
  const isScrubbingRef = useRef<boolean>(false);
  const decoderRecoverySeekRef = useRef<number | null>(null);
  const remuxFallbackAttemptedRef = useRef<boolean>(false);
  const directSeekBurstStartRef = useRef<number>(0);
  const lastDirectSeekCommitAtRef = useRef<number>(0);
  const lastRemuxCommitAtRef = useRef<number>(0);
  const lastStallRecoveryAtRef = useRef<number>(0);
  const lastQualityCheckRef = useRef<{ time: number; frames: number; stagnantCount: number }>({
    time: 0,
    frames: 0,
    stagnantCount: 0,
  });

  // Persisted settings & bookmarks
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadJson<AppSettings>(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    return {
      ...DEFAULT_SETTINGS,
      ...loaded,
      subtitleStyle: {
        ...DEFAULT_SETTINGS.subtitleStyle,
        ...(loaded.subtitleStyle ?? {}),
      },
    };
  });
  const [streams, setStreams] = useState<CloudStream[]>(loadStreams);
  const [eq, setEq] = useState<AudioEqState>(() => loadJson(STORAGE_KEYS.eq, DEFAULT_EQ));
  const [resumeMap, setResumeMap] = useState<Record<string, ResumeEntry>>(() =>
    settings.rememberPosition ? loadResumeMap() : {}
  );
  const resumeMapRef = useRef<Record<string, ResumeEntry>>(resumeMap);
  resumeMapRef.current = resumeMap;

  // Persisted queue & active playback state
  const initialQueueState = useMemo(() => {
    if (!settings.rememberPosition) {
      return { queue: INITIAL_QUEUE, activeId: INITIAL_QUEUE[0]?.id ?? null };
    }
    const restored = loadPersistedQueueState();
    return restored.queue.length > 0
      ? restored
      : { queue: INITIAL_QUEUE, activeId: INITIAL_QUEUE[0]?.id ?? null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [queue, setQueue] = useState<MediaItem[]>(initialQueueState.queue);
  const [activeId, setActiveId] = useState<string | null>(initialQueueState.activeId);
  const [isPlaying, setIsPlaying] = useState(false);
  isPlayingRef.current = isPlaying;
  const [isBuffering, setIsBuffering] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTime;
  const lastUiTimeRef = useRef(-1);
  const [duration, setDuration] = useState(
    () => initialQueueState.queue.find((q) => q.id === initialQueueState.activeId)?.duration ?? 0
  );
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const [volume, setVolume] = useState(0.85);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const seekStepRef = useRef(settings.seekStepSeconds);
  seekStepRef.current = settings.seekStepSeconds;
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [shuffle, setShuffle] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);

  // Multi-track audio, subtitle streams & chapter markers
  const [audioTracks, setAudioTracks] = useState<MediaAudioTrack[]>([]);
  const [activeAudioTrackId, setActiveAudioTrackId] = useState<string | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<MediaSubtitleTrack[]>([]);
  const [activeSubtitleTrackId, setActiveSubtitleTrackId] = useState<string | null>(null);
  const [chapters, setChapters] = useState<ChapterMarker[]>([]);

  // Subtitles (empty until user loads SRT/VTT/ASS or selects embedded stream)
  const [subtitles, setSubtitles] = useState<SubtitleCue[]>([]);
  const [subtitleFileName, setSubtitleFileName] = useState('');
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0);

  // Video FX, Build Kit info & UI chrome
  const [videoFx, setVideoFx] = useState<VideoEffects>(DEFAULT_VIDEO_FX);
  const [buildKitInfo, setBuildKitInfo] = useState<BuildKitInfoResponse | null>(null);
  const [buildKitProgress, setBuildKitProgress] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('queue');
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fsControlsVisible, setFsControlsVisible] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const [miniMode, setMiniMode] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [stageOsd, setStageOsd] = useState<StageOsdState | null>(null);

  const activeItem = useMemo(
    () => queue.find((item) => item.id === activeId) ?? null,
    [queue, activeId]
  );
  const activeItemRef = useRef(activeItem);
  activeItemRef.current = activeItem;

  const shouldUseCors = useMemo(() => {
    if (!activeItem) return true;
    return shouldUseCorsForSource(
      activeItem.url,
      Boolean(activeItem.nativePath),
      typeof window !== 'undefined' ? window.location.origin : ''
    );
  }, [activeItem]);

  const needsWebAudioDsp = useMemo(() => {
    if (!shouldUseCors) return false;
    return (
      isEqProcessingActive(eq) ||
      volume > 1 ||
      (activeItem?.kind === 'audio' && settings.showVisualizer && !settings.lightweightMode)
    );
  }, [shouldUseCors, eq, volume, activeItem?.kind, settings.showVisualizer, settings.lightweightMode]);
  const needsWebAudioDspRef = useRef(needsWebAudioDsp);
  needsWebAudioDspRef.current = needsWebAudioDsp;

  const activeCue = useMemo(
    () => findActiveCue(subtitles, currentTime, subtitleOffsetMs),
    [subtitles, currentTime, subtitleOffsetMs]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1900);
  }, []);

  const triggerOsd = useCallback(
    (kind: StageOsdState['kind'], label: string, value?: string, percent?: number) => {
      osdSeqRef.current += 1;
      setStageOsd({ id: osdSeqRef.current, kind, label, value, percent });
      window.clearTimeout(osdTimerRef.current);
      osdTimerRef.current = window.setTimeout(() => setStageOsd(null), 2000);
    },
    []
  );

  const scheduleBuffering = useCallback((delayMs = 280) => {
    if (delayMs <= 0) {
      window.clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = 0;
      setIsBuffering(true);
      return;
    }
    if (bufferingTimerRef.current !== 0) return;
    bufferingTimerRef.current = window.setTimeout(() => {
      bufferingTimerRef.current = 0;
      setIsBuffering(true);
    }, delayMs);
  }, []);

  const clearBuffering = useCallback(() => {
    window.clearTimeout(bufferingTimerRef.current);
    bufferingTimerRef.current = 0;
    setIsBuffering(false);
  }, []);

  // Apply customizable accent theme CSS variables & lightweight mode class
  useEffect(() => {
    const theme = ACCENT_THEMES[settings.accent] ?? ACCENT_THEMES.amber;
    const root = document.documentElement;
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--accent-hover', theme.hover);
    root.style.setProperty('--accent-muted', theme.muted);
    root.style.setProperty('--accent-ring', theme.ring);
    root.style.setProperty('--accent-text', theme.text);
    root.classList.toggle('lightweight-mode', settings.lightweightMode);
  }, [settings.accent, settings.lightweightMode]);

  // Persist user preferences, queue, resume timestamps, streams & EQ (debounced for slider smoothness)
  useEffect(() => {
    if (!settings.rememberPosition) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
      } catch {
        // Ignore storage quota errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    if (!settings.rememberPosition) return;
    const timer = window.setTimeout(() => {
      savePersistedQueueState(queue, activeId);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [queue, activeId, settings.rememberPosition]);

  useEffect(() => {
    if (!settings.rememberPosition) return;
    const timer = window.setTimeout(() => {
      saveResumeMap(resumeMap);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [resumeMap, settings.rememberPosition]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.streams, JSON.stringify(streams));
    } catch {
      // Ignore storage quota errors
    }
  }, [streams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEYS.eq, JSON.stringify(eq));
      } catch {
        // Ignore storage quota errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [eq]);

  // Auto-collapse drawer when window shrinks or after idle playback
  useEffect(() => {
    if (displayProfile.autoOverlayDrawer && drawerOpen) {
      setDrawerOpen(false);
    }
    // Only run when crossing compact breakpoint
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayProfile.autoOverlayDrawer]);

  const schedulePanelAutoCollapse = useCallback(() => {
    window.clearTimeout(autoCollapseTimerRef.current);
    if (!settings.autoCollapseDrawer || !drawerOpen || !isPlaying || panelHoverRef.current) {
      return;
    }
    autoCollapseTimerRef.current = window.setTimeout(() => {
      if (panelHoverRef.current) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const panelEl = document.querySelector('[aria-label="Media workspace panel"]');
      if (
        activeEl &&
        panelEl &&
        panelEl.contains(activeEl) &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT')
      ) {
        return;
      }
      setDrawerOpen(false);
    }, 3500);
  }, [settings.autoCollapseDrawer, drawerOpen, isPlaying]);

  useEffect(() => {
    if (!drawerOpen) {
      panelHoverRef.current = false;
      window.clearTimeout(autoCollapseTimerRef.current);
      return;
    }
    schedulePanelAutoCollapse();
    return () => window.clearTimeout(autoCollapseTimerRef.current);
  }, [drawerOpen, schedulePanelAutoCollapse]);

  const handlePanelPointerChange = useCallback(
    (inside: boolean) => {
      panelHoverRef.current = inside;
      if (inside) {
        window.clearTimeout(autoCollapseTimerRef.current);
      } else {
        schedulePanelAutoCollapse();
      }
    },
    [schedulePanelAutoCollapse]
  );

  const recordResumePosition = useCallback(
    (item: MediaItem | null, posSeconds: number, durSeconds: number) => {
      if (!settings.rememberPosition || !item) return;
      setResumeMap((prev) => upsertResumeEntry(prev, item, posSeconds, durSeconds));
    },
    [settings.rememberPosition]
  );

  // Track Electron maximize state & native file-open events (including Windows file associations)
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    api.isMaximized().then(setIsMaximized).catch(() => undefined);
    const unsubMax = api.onMaximizedChange((val) => setIsMaximized(val));
    const unsubOpen = api.onFileOpen((paths) => {
      if (paths.length === 0) return;
      const items: MediaItem[] = paths.map((filePath) => {
        const fileUrl = `file://${filePath.replace(/\\/g, '/')}`;
        return {
          id: `native-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: deriveTitleFromSource(filePath),
          kind: detectMediaKind(filePath),
          sourceType: 'local',
          url: fileUrl,
          nativePath: filePath,
          duration: 0,
          formatLabel: getFormatLabel(filePath),
          addedAt: Date.now(),
        };
      });
      setQueue((prev) => [...prev, ...items]);
      setActiveId(items[0].id);
      setIsPlaying(true);
      if (settings.autoCollapseDrawer) {
        setDrawerOpen(false);
      }
      showToast(`Opened ${items.length} file${items.length > 1 ? 's' : ''}`);
    });
    return () => {
      unsubMax();
      unsubOpen();
    };
  }, [showToast, settings.autoCollapseDrawer]);

  // Fetch Build Kit ZIP status & size ONLY in Web Preview version
  useEffect(() => {
    if (!showBuildKit) return;
    fetch('/api/build-kit/info', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data: BuildKitInfoResponse | null) => {
        if (data && typeof data.filename === 'string') {
          setBuildKitInfo(data);
        }
      })
      .catch(() => undefined);
  }, [showBuildKit]);

  // Audio engine hook (native pass-through when flat, Web Audio DSP on demand)
  const { analyserRef, attachMediaElement, ensureContext } = useAudioEngine({
    mediaRef: videoRef,
    eq,
    volume,
    muted,
    dspRequired: needsWebAudioDsp,
  });

  // Attach Web Audio DSP lazily when user enables EQ, >100% boost, pan, or audio visualizer
  useEffect(() => {
    if (needsWebAudioDsp && activeItem) {
      attachMediaElement(shouldUseCors);
    }
  }, [needsWebAudioDsp, activeItem, shouldUseCors, attachMediaElement]);

  const playVideoSafely = useCallback(
    (video: HTMLVideoElement, allowWebAudio: boolean) => {
      if (allowWebAudio && needsWebAudioDspRef.current) {
        ensureContext();
      }
      if (!video.preservesPitch) {
        video.preservesPitch = true;
      }
      if (video.playbackRate !== playbackRateRef.current) {
        video.playbackRate = playbackRateRef.current;
      }
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          const errName =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name?: string }).name)
              : '';
          if (errName === 'AbortError') return;
          if (errName === 'NotAllowedError') {
            setIsPlaying(false);
            return;
          }
          if (video.error) {
            setIsPlaying(false);
          }
        });
      }
    },
    [ensureContext]
  );

  // Load real media (local file, Electron HTTP loopback/FFmpeg remux stream, or HLS .m3u8) into HTML5 <video>
  useEffect(() => {
    const video = videoRef.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    window.clearTimeout(seekCoalesceTimerRef.current);
    seekCoalesceTimerRef.current = 0;
    window.clearTimeout(remuxSeekTimerRef.current);
    remuxSeekTimerRef.current = 0;
    window.clearTimeout(bufferingTimerRef.current);
    bufferingTimerRef.current = 0;
    seekTargetRef.current = null;
    pendingDirectSeekRef.current = null;
    remuxLoadingRef.current = false;
    pausedForSeekRef.current = false;
    isScrubbingRef.current = false;
    decoderRecoverySeekRef.current = null;
    remuxFallbackAttemptedRef.current = false;
    directSeekBurstStartRef.current = 0;
    lastDirectSeekCommitAtRef.current = 0;
    lastRemuxCommitAtRef.current = 0;
    lastQualityCheckRef.current = { time: 0, frames: 0, stagnantCount: 0 };

    const loadSeq = ++loadSeqRef.current;
    remuxSeqRef.current += 1;
    usingRemuxRef.current = false;
    remuxOffsetRef.current = 0;
    remuxAudioIndexRef.current = undefined;
    audioTracksSourceRef.current = 'none';
    resumedItemIdRef.current = null;
    lastResumeWriteRef.current = 0;

    setMediaError(null);
    clearBuffering();
    setLoopA(null);
    setLoopB(null);
    setCurrentTime(0);
    setAudioTracks([]);
    setActiveAudioTrackId(null);
    setSubtitleTracks([]);
    setActiveSubtitleTrackId(null);
    setChapters(activeItem?.chapters ?? []);

    if (!activeItem) {
      if (video) {
        video.removeAttribute('src');
        video.load();
      }
      setDuration(0);
      setIsPlaying(false);
      return;
    }

    if (!video) return;

    const isRtspOrRtmp =
      /^rtsp:\/\//i.test(activeItem.url) || /^rtmp:\/\//i.test(activeItem.url);

    if (isRtspOrRtmp && !window.electronAPI) {
      setMediaError(
        'RTSP/RTMP streams require the native Windows Electron build with bundled FFmpeg. Use an HTTP/MP4 or HLS (.m3u8) URL in Web Preview.'
      );
      setIsPlaying(false);
      return;
    }

    setDuration(activeItem.duration || 0);
    scheduleBuffering(220);
    attachMediaElement(shouldUseCors);

    const hasPendingDirectResume =
      settings.rememberPosition &&
      !activeItem.isLive &&
      getResumeTimeForItem(resumeMapRef.current, activeItem) > 0;

    const loadDirectSource = async (sourceUrl: string) => {
      if (loadSeq !== loadSeqRef.current) return;
      const isHls =
        getExtension(sourceUrl) === 'm3u8' || /m3u8/i.test(sourceUrl);

      if (isHls) {
        const { default: HlsLib } = await import('hls.js');
        if (loadSeq !== loadSeqRef.current) return;
        if (HlsLib.isSupported()) {
          const hls = new HlsLib({
            enableWorker: true,
            lowLatencyMode: false,
            capLevelToPlayerSize: true,
            startFragPrefetch: true,
            backBufferLength: 20,
            maxBufferLength: 30,
            maxMaxBufferLength: 60,
            maxBufferSize: 60 * 1000 * 1000,
            maxBufferHole: 0.5,
            maxFragLookUpTolerance: 0.25,
            nudgeOffset: 0.1,
            nudgeMaxRetry: 5,
          });
          let lastMediaRecoveryAt = 0;
          hlsRef.current = hls;
          hls.loadSource(sourceUrl);
          hls.attachMedia(video);

          hls.on(HlsLib.Events.MANIFEST_PARSED, () => {
            if (loadSeq !== loadSeqRef.current) return;
            setIsBuffering(false);
            if (isPlayingRef.current && !hasPendingDirectResume) {
              playVideoSafely(video, shouldUseCors);
            }
          });

          hls.on(HlsLib.Events.AUDIO_TRACKS_UPDATED, (_e, data) => {
            if (loadSeq !== loadSeqRef.current) return;
            audioTracksSourceRef.current = 'hls';
            const mapped: MediaAudioTrack[] = data.audioTracks.map((t, idx) => ({
              id: `hls-audio-${t.id}`,
              index: t.id,
              label: formatAudioTrackLabel({
                order: idx + 1,
                language: t.lang,
                title: t.name,
                codec: t.audioCodec,
                channels: t.channels ? Number(t.channels) : undefined,
                isDefault: t.default,
              }),
              language: t.lang,
              codec: t.audioCodec,
              channels: t.channels ? Number(t.channels) : undefined,
              isDefault: Boolean(t.default),
              source: 'hls',
            }));
            setAudioTracks(mapped);
            setActiveAudioTrackId(
              hls.audioTrack >= 0 ? `hls-audio-${hls.audioTrack}` : mapped[0]?.id ?? null
            );
          });

          hls.on(HlsLib.Events.AUDIO_TRACK_SWITCHED, (_e, data) => {
            if (loadSeq !== loadSeqRef.current) return;
            setActiveAudioTrackId(`hls-audio-${data.id}`);
          });

          hls.on(HlsLib.Events.SUBTITLE_TRACKS_UPDATED, (_e, data) => {
            if (loadSeq !== loadSeqRef.current) return;
            const mapped: MediaSubtitleTrack[] = data.subtitleTracks.map((t, idx) => ({
              id: `hls-sub-${t.id}`,
              index: t.id,
              label: t.name || t.lang || `Subtitle ${idx + 1}`,
              language: t.lang,
              source: 'hls',
            }));
            setSubtitleTracks(mapped);
            if (hls.subtitleTrack >= 0) {
              setActiveSubtitleTrackId(`hls-sub-${hls.subtitleTrack}`);
            }
          });

          hls.on(HlsLib.Events.ERROR, (_event, data) => {
            if (loadSeq !== loadSeqRef.current) return;
            if (!data.fatal) {
              if (
                data.details === HlsLib.ErrorDetails.BUFFER_STALLED_ERROR ||
                data.details === HlsLib.ErrorDetails.BUFFER_SEEK_OVER_HOLE
              ) {
                if (video.paused && isPlayingRef.current && video.readyState >= 2) {
                  playVideoSafely(video, shouldUseCors);
                }
              }
              return;
            }
            if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR) {
              const now = Date.now();
              if (now - lastMediaRecoveryAt > 2000) {
                lastMediaRecoveryAt = now;
                hls.recoverMediaError();
                return;
              }
            }
            setIsBuffering(false);
            setIsPlaying(false);
            setMediaError(
              'Stream failed to load. Check the URL, internet connection, or CORS permissions on the remote server.'
            );
          });
          return;
        }
      }

      video.src = sourceUrl;
      video.load();
      // Wait for loadedmetadata/canplay when resuming so playback starts cleanly at the saved timestamp
      if (isPlayingRef.current && !hasPendingDirectResume) {
        playVideoSafely(video, shouldUseCors);
      }
    };

    const api = window.electronAPI;
    const resolveAndLoadDirect = async () => {
      if (loadSeq !== loadSeqRef.current) return;
      const isLocalNative =
        Boolean(activeItem.nativePath) || /^file:\/\//i.test(activeItem.url);
      if (api?.getDirectMediaUrl && isLocalNative) {
        const directHttpUrl = await api.getDirectMediaUrl(
          activeItem.nativePath || activeItem.url
        );
        if (loadSeq !== loadSeqRef.current) return;
        if (!directHttpUrl) {
          setIsBuffering(false);
          setIsPlaying(false);
          setMediaError(
            'Could not read this local file on disk. Verify the file still exists and is accessible.'
          );
          return;
        }
        await loadDirectSource(directHttpUrl);
        return;
      }
      await loadDirectSource(activeItem.url);
    };

    if (api?.probeMedia) {
      const probeTarget = activeItem.nativePath || activeItem.url;
      void api
        .probeMedia(probeTarget)
        .then(async (probe) => {
          if (loadSeq !== loadSeqRef.current) return;
          if (!probe) {
            if (isRtspOrRtmp) {
              setIsBuffering(false);
              setIsPlaying(false);
              setMediaError('FFmpeg could not connect to this RTSP/RTMP stream.');
              return;
            }
            await resolveAndLoadDirect();
            return;
          }

          const preferredAudio = pickPreferredAudioTrack(probe.audioTracks);
          if (probe.audioTracks.length > 0) {
            audioTracksSourceRef.current = 'ffmpeg';
            setAudioTracks(probe.audioTracks);
            setActiveAudioTrackId(preferredAudio?.id ?? probe.audioTracks[0].id);
            remuxAudioIndexRef.current = preferredAudio?.index ?? probe.audioTracks[0].index;
          }
          setSubtitleTracks(probe.subtitleTracks);
          setChapters(probe.chapters);

          if (probe.duration > 0) {
            setDuration(probe.duration);
          }
          if (probe.duration > 0 || (probe.width && probe.height) || probe.chapters.length > 0) {
            setQueue((prev) => {
              let changed = false;
              const next = prev.map((item) => {
                if (item.id !== activeItem.id) return item;
                const nextDur = probe.duration > 0 ? probe.duration : item.duration;
                const nextRes =
                  probe.width && probe.height ? `${probe.width}×${probe.height}` : item.resolution;
                const nextChapters = probe.chapters.length > 0 ? probe.chapters : item.chapters;
                if (
                  nextDur === item.duration &&
                  nextRes === item.resolution &&
                  nextChapters === item.chapters
                ) {
                  return item;
                }
                changed = true;
                return {
                  ...item,
                  duration: nextDur,
                  resolution: nextRes,
                  chapters: nextChapters,
                };
              });
              return changed ? next : prev;
            });
          }

          if (probe.needsRemux) {
            const resumeStart =
              settings.rememberPosition && !activeItem.isLive
                ? getResumeTimeForItem(resumeMapRef.current, activeItem)
                : 0;
            const remuxUrl = await api.getRemuxStreamUrl({
              source: probeTarget,
              startSeconds: resumeStart,
              audioStreamIndex: preferredAudio?.index ?? probe.audioTracks[0]?.index,
              kind: activeItem.kind,
            });
            if (loadSeq !== loadSeqRef.current) return;

            if (remuxUrl) {
              usingRemuxRef.current = true;
              remuxLoadingRef.current = true;
              remuxOffsetRef.current = resumeStart;
              resumedItemIdRef.current = activeItem.id;
              if (resumeStart > 0) {
                lastUiTimeRef.current = resumeStart;
                currentTimeRef.current = resumeStart;
                setCurrentTime(resumeStart);
                triggerOsd('info', 'Resumed', formatDuration(resumeStart));
              }
              video.src = remuxUrl;
              video.load();
              return;
            }
          }

          await resolveAndLoadDirect();
        })
        .catch(() => {
          void resolveAndLoadDirect();
        });
    } else {
      void resolveAndLoadDirect();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id, activeItem?.url, activeItem?.nativePath, shouldUseCors]);

  // Sync play/pause & playbackRate with HTML5 <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeItem) return;
    if (!video.preservesPitch) {
      video.preservesPitch = true;
    }
    if (video.playbackRate !== playbackRate) {
      video.playbackRate = playbackRate;
    }
    if (isPlaying) {
      const hasSource = Boolean(
        video.getAttribute('src') || video.currentSrc || hlsRef.current
      );
      if (!hasSource) return;
      if (video.paused && video.readyState >= 1) {
        playVideoSafely(video, shouldUseCors);
      }
    } else {
      video.pause();
    }
  }, [isPlaying, playbackRate, activeItem, shouldUseCors, playVideoSafely]);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    const idx = queue.findIndex((i) => i.id === activeId);
    const nextIdx = getNextQueueIndex(idx, queue.length, repeat, shuffle);
    if (nextIdx >= 0) {
      setActiveId(queue[nextIdx].id);
      lastUiTimeRef.current = -1;
      setCurrentTime(0);
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
    }
  }, [queue, activeId, repeat, shuffle]);

  const handlePrevious = useCallback(() => {
    if (queue.length === 0) return;
    if (currentTimeRef.current > 4) {
      window.clearTimeout(seekCoalesceTimerRef.current);
      seekCoalesceTimerRef.current = 0;
      seekTargetRef.current = null;
      pendingDirectSeekRef.current = null;
      lastUiTimeRef.current = -1;
      currentTimeRef.current = 0;
      setCurrentTime(0);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
      }
      return;
    }
    const idx = queue.findIndex((i) => i.id === activeId);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    setActiveId(queue[prevIdx].id);
    lastUiTimeRef.current = -1;
    setCurrentTime(0);
    setIsPlaying(true);
  }, [queue, activeId]);

  const loopARef = useRef(loopA);
  loopARef.current = loopA;
  const loopBRef = useRef(loopB);
  loopBRef.current = loopB;
  const rememberPositionRef = useRef(settings.rememberPosition);
  rememberPositionRef.current = settings.rememberPosition;
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;

  const commitDirectSeek = useCallback(
    (
      video: HTMLVideoElement,
      targetSeconds: number,
      opts?: { pauseBeforeSeek?: boolean; useFastSeek?: boolean }
    ) => {
      pendingDirectSeekRef.current = null;
      lastDirectSeekCommitAtRef.current = performance.now();
      if (Math.abs(video.currentTime - targetSeconds) <= 0.05) {
        if (
          pausedForSeekRef.current &&
          !isScrubbingRef.current &&
          isPlayingRef.current &&
          video.paused
        ) {
          pausedForSeekRef.current = false;
          playVideoSafely(video, shouldUseCors);
        }
        return;
      }
      if (opts?.pauseBeforeSeek && !video.paused) {
        pausedForSeekRef.current = true;
        video.pause();
      }
      const fastSeekFn = (video as HTMLVideoElement & { fastSeek?: (time: number) => void })
        .fastSeek;
      if (opts?.useFastSeek && typeof fastSeekFn === 'function') {
        fastSeekFn.call(video, targetSeconds);
      } else {
        video.currentTime = targetSeconds;
      }
    },
    [playVideoSafely, shouldUseCors]
  );

  // Wire native <video> element events + per-file resume timestamp saving/restoring
  useEffect(() => {
    const video = videoRef.current;
    const activeIdSnapshot = activeItemRef.current?.id;
    if (!video || !activeIdSnapshot) return;

    const onTimeUpdate = () => {
      const item = activeItemRef.current;
      if (!item) return;

      // Avoid snapping UI playhead backwards while a user scrub/seek is still settling
      if (
        video.seeking ||
        isScrubbingRef.current ||
        pendingDirectSeekRef.current !== null ||
        remuxSeekTimerRef.current !== 0 ||
        remuxLoadingRef.current
      ) {
        return;
      }

      const t = usingRemuxRef.current ? remuxOffsetRef.current + video.currentTime : video.currentTime;
      const totalDur =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationRef.current;

      const curLoopA = loopARef.current;
      const curLoopB = loopBRef.current;
      if (shouldLoopAB(t, curLoopA, curLoopB) && curLoopA !== null) {
        if (!usingRemuxRef.current) {
          commitDirectSeek(video, curLoopA);
        } else {
          const localA = curLoopA - remuxOffsetRef.current;
          if (localA >= 0 && isLocalTimeBuffered(video, localA, 0.25)) {
            commitDirectSeek(video, localA);
          }
        }
        lastUiTimeRef.current = curLoopA;
        currentTimeRef.current = curLoopA;
        setCurrentTime(curLoopA);
        return;
      }

      if (!video.paused && video.readyState >= 2) {
        clearBuffering();
      }

      // 5Hz UI quantization reduces React render churn by 50% while keeping scrubber & cues responsive
      const quantized = Math.round(t * 5) / 5;
      if (Math.abs(quantized - lastUiTimeRef.current) >= 0.19) {
        lastUiTimeRef.current = quantized;
        currentTimeRef.current = quantized;
        setCurrentTime(quantized);
      }

      const now = Date.now();
      if (rememberPositionRef.current && now - lastResumeWriteRef.current >= 5000) {
        lastResumeWriteRef.current = now;
        recordResumePosition(item, t, totalDur);
      }
    };

    const onLoadedMeta = () => {
      const item = activeItemRef.current;
      if (!item) return;
      remuxLoadingRef.current = false;
      clearBuffering();
      if (!video.preservesPitch) video.preservesPitch = true;
      if (video.playbackRate !== playbackRateRef.current) {
        video.playbackRate = playbackRateRef.current;
      }

      // Detect native HTML5 multi-audio tracks (e.g., Safari/Edge/Chromium experimental)
      if (!hlsRef.current && audioTracksSourceRef.current !== 'ffmpeg') {
        const native = readNativeAudioTracks(video);
        if (native.tracks.length > 0) {
          audioTracksSourceRef.current = 'native';
          setAudioTracks(native.tracks);
          setActiveAudioTrackId(native.activeId);
        }
      }

      const videoDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const curDuration = durationRef.current;
      const effectiveDur = usingRemuxRef.current ? curDuration || videoDur : videoDur || curDuration;

      if (effectiveDur > 0 && effectiveDur !== curDuration) {
        setDuration(effectiveDur);
      }
      if (videoDur > 0 || video.videoWidth > 0) {
        setQueue((prev) => {
          let changed = false;
          const next = prev.map((entry) => {
            if (entry.id !== item.id) return entry;
            const nextDur =
              entry.duration === 0 && effectiveDur > 0 ? effectiveDur : entry.duration;
            const nextRes =
              !entry.resolution && video.videoWidth > 0
                ? `${video.videoWidth}×${video.videoHeight}`
                : entry.resolution;
            if (nextDur === entry.duration && nextRes === entry.resolution) return entry;
            changed = true;
            return { ...entry, duration: nextDur, resolution: nextRes };
          });
          return changed ? next : prev;
        });
      }

      if (decoderRecoverySeekRef.current !== null && !usingRemuxRef.current) {
        const recoverSec = decoderRecoverySeekRef.current;
        decoderRecoverySeekRef.current = null;
        if (recoverSec > 0 && (effectiveDur === 0 || recoverSec < effectiveDur - 0.5)) {
          commitDirectSeek(video, recoverSec, { pauseBeforeSeek: true });
          lastUiTimeRef.current = recoverSec;
          currentTimeRef.current = recoverSec;
          setCurrentTime(recoverSec);
        }
      } else if (
        rememberPositionRef.current &&
        !usingRemuxRef.current &&
        resumedItemIdRef.current !== item.id &&
        effectiveDur > 8
      ) {
        resumedItemIdRef.current = item.id;
        const resumeSec = getResumeTimeForItem(resumeMapRef.current, item);
        if (resumeSec > 0 && resumeSec < effectiveDur - 3) {
          commitDirectSeek(video, resumeSec);
          lastUiTimeRef.current = resumeSec;
          currentTimeRef.current = resumeSec;
          setCurrentTime(resumeSec);
          triggerOsd('info', 'Resumed', formatDuration(resumeSec));
        }
      }

      if (
        !isScrubbingRef.current &&
        !video.seeking &&
        isPlayingRef.current &&
        video.paused
      ) {
        pausedForSeekRef.current = false;
        playVideoSafely(video, shouldUseCors);
      }
    };

    const onPause = () => {
      const item = activeItemRef.current;
      if (!item || pausedForSeekRef.current || isScrubbingRef.current || remuxLoadingRef.current) {
        return;
      }
      const t = usingRemuxRef.current ? remuxOffsetRef.current + video.currentTime : video.currentTime;
      const totalDur =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationRef.current;
      recordResumePosition(item, t, totalDur);
    };

    const onSeeking = () => {
      // Do not flash a buffering overlay while a seek is actively jumping frames
      if (!activeItemRef.current) return;
    };

    const onSeeked = () => {
      if (!activeItemRef.current) return;
      // If a rapid-tap burst timer is still accumulating taps, wait for it instead of intermediate seeks
      if (pendingDirectSeekRef.current !== null && seekCoalesceTimerRef.current === 0) {
        const queuedTarget = pendingDirectSeekRef.current;
        commitDirectSeek(video, queuedTarget, {
          pauseBeforeSeek: isScrubbingRef.current,
        });
        return;
      }

      if (pendingDirectSeekRef.current === null) {
        seekTargetRef.current = null;
      }
      if (video.readyState >= 2 || video.paused) {
        clearBuffering();
      }
      if (
        !isScrubbingRef.current &&
        pendingDirectSeekRef.current === null &&
        remuxSeekTimerRef.current === 0 &&
        isPlayingRef.current &&
        video.paused &&
        video.readyState >= 2
      ) {
        pausedForSeekRef.current = false;
        playVideoSafely(video, shouldUseCors);
      }
    };

    const onLoadedData = () => {
      if (!activeItemRef.current) return;
      remuxLoadingRef.current = false;
      clearBuffering();
    };

    const onCanPlay = () => {
      if (!activeItemRef.current) return;
      remuxLoadingRef.current = false;
      clearBuffering();
      if (!video.preservesPitch) video.preservesPitch = true;
      if (video.playbackRate !== playbackRateRef.current) {
        video.playbackRate = playbackRateRef.current;
      }
      if (
        !isScrubbingRef.current &&
        !video.seeking &&
        pendingDirectSeekRef.current === null &&
        remuxSeekTimerRef.current === 0 &&
        isPlayingRef.current &&
        video.paused
      ) {
        pausedForSeekRef.current = false;
        playVideoSafely(video, shouldUseCors);
      }
    };
    const onWaiting = () => {
      if (!activeItemRef.current || isScrubbingRef.current || video.seeking) return;
      scheduleBuffering(900);
    };
    const onStalled = () => {
      if (!activeItemRef.current || isScrubbingRef.current || video.seeking) return;
      if (video.readyState < 2) {
        scheduleBuffering(900);
      }
    };
    const onPlaying = () => {
      remuxLoadingRef.current = false;
      pausedForSeekRef.current = false;
      clearBuffering();
      setMediaError(null);
      if (shouldUseCors && needsWebAudioDspRef.current) ensureContext();
    };
    const onEnded = () => {
      clearBuffering();
      const item = activeItemRef.current;
      if (item && rememberPositionRef.current) {
        const totalDur =
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationRef.current;
        recordResumePosition(item, totalDur, totalDur);
      }
      handleNextRef.current();
    };
    const onError = () => {
      const item = activeItemRef.current;
      if (!item) return;
      if (!video.currentSrc && !video.getAttribute('src')) return;

      // Automatic FFmpeg remux fallback if direct HTML5/MediaFoundation decode fails in Electron
      if (
        !usingRemuxRef.current &&
        !remuxFallbackAttemptedRef.current &&
        window.electronAPI?.getRemuxStreamUrl
      ) {
        remuxFallbackAttemptedRef.current = true;
        const resumeAt = currentTimeRef.current;
        const loadSeq = loadSeqRef.current;
        const remuxSeq = ++remuxSeqRef.current;
        remuxLoadingRef.current = true;
        scheduleBuffering(200);
        void window.electronAPI
          .getRemuxStreamUrl({
            source: item.nativePath || item.url,
            startSeconds: resumeAt,
            audioStreamIndex: remuxAudioIndexRef.current,
            kind: item.kind,
          })
          .then((remuxUrl) => {
            if (loadSeq !== loadSeqRef.current || remuxSeq !== remuxSeqRef.current) return;
            if (!remuxUrl || !videoRef.current) {
              remuxLoadingRef.current = false;
              clearBuffering();
              setIsPlaying(false);
              setMediaError(
                'This format or stream could not be decoded in the current environment.'
              );
              return;
            }
            usingRemuxRef.current = true;
            remuxOffsetRef.current = resumeAt;
            videoRef.current.src = remuxUrl;
            videoRef.current.load();
          });
        return;
      }

      remuxLoadingRef.current = false;
      clearBuffering();
      setIsPlaying(false);
      setMediaError(
        'This format or stream could not be decoded in the current environment. Try MP4/WebM/MP3 or load it in the native Windows desktop app.'
      );
    };

    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onLoadedMeta);
    video.addEventListener('loadeddata', onLoadedData);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('stalled', onStalled);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);

    const nativeAudioList = getNativeAudioTrackList(video);
    const syncNativeTracks = () => {
      if (hlsRef.current || audioTracksSourceRef.current === 'ffmpeg') return;
      const native = readNativeAudioTracks(video);
      if (native.tracks.length > 0) {
        audioTracksSourceRef.current = 'native';
        setAudioTracks(native.tracks);
        setActiveAudioTrackId(native.activeId);
      }
    };
    nativeAudioList?.addEventListener?.('addtrack', syncNativeTracks);
    nativeAudioList?.addEventListener?.('removetrack', syncNativeTracks);
    nativeAudioList?.addEventListener?.('change', syncNativeTracks);

    return () => {
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onLoadedMeta);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('seeking', onSeeking);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('stalled', onStalled);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      nativeAudioList?.removeEventListener?.('addtrack', syncNativeTracks);
      nativeAudioList?.removeEventListener?.('removetrack', syncNativeTracks);
      nativeAudioList?.removeEventListener?.('change', syncNativeTracks);
    };
  }, [
    activeItem?.id,
    shouldUseCors,
    ensureContext,
    playVideoSafely,
    commitDirectSeek,
    recordResumePosition,
    triggerOsd,
    scheduleBuffering,
    clearBuffering,
  ]);

  // Frozen-video-frame watchdog: detects if audio/playhead advances while video decoder stops presenting frames
  useEffect(() => {
    if (!isPlaying || activeItem?.kind !== 'video') {
      lastQualityCheckRef.current = { time: 0, frames: 0, stagnantCount: 0 };
      return;
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const item = activeItemRef.current;
      if (!video || !item || item.kind !== 'video') return;
      if (
        video.paused ||
        video.seeking ||
        video.readyState < 2 ||
        video.videoWidth === 0 ||
        isScrubbingRef.current ||
        pendingDirectSeekRef.current !== null ||
        remuxSeekTimerRef.current !== 0 ||
        remuxLoadingRef.current
      ) {
        lastQualityCheckRef.current.stagnantCount = 0;
        return;
      }

      const quality =
        typeof video.getVideoPlaybackQuality === 'function'
          ? video.getVideoPlaybackQuality()
          : null;
      const webkitFrames =
        (video as HTMLVideoElement & { webkitDecodedFrameCount?: number }).webkitDecodedFrameCount ?? 0;
      const totalFrames = quality?.totalVideoFrames ?? webkitFrames;
      const curT = video.currentTime;
      const prev = lastQualityCheckRef.current;

      if (prev.time > 0 && curT - prev.time >= 0.45 && totalFrames <= prev.frames) {
        const nextStagnant = prev.stagnantCount + 1;
        lastQualityCheckRef.current = { time: curT, frames: totalFrames, stagnantCount: nextStagnant };

        if (nextStagnant >= 2 && Date.now() - lastStallRecoveryAtRef.current > 4000) {
          lastStallRecoveryAtRef.current = Date.now();
          lastQualityCheckRef.current.stagnantCount = 0;

          if (hlsRef.current) {
            hlsRef.current.recoverMediaError();
          } else if (usingRemuxRef.current && window.electronAPI) {
            const resumeAt = remuxOffsetRef.current + curT;
            const loadSeq = loadSeqRef.current;
            const remuxSeq = ++remuxSeqRef.current;
            remuxLoadingRef.current = true;
            void window.electronAPI
              .getRemuxStreamUrl({
                source: item.nativePath || item.url,
                startSeconds: resumeAt,
                audioStreamIndex: remuxAudioIndexRef.current,
                kind: item.kind,
              })
              .then((remuxUrl) => {
                if (loadSeq !== loadSeqRef.current || remuxSeq !== remuxSeqRef.current) return;
                if (!remuxUrl || !videoRef.current) return;
                remuxOffsetRef.current = resumeAt;
                videoRef.current.src = remuxUrl;
                videoRef.current.load();
              });
          } else {
            // Perform a full decoder pipeline reset at the exact timestamp to clear GPU/D3D11 frame stalls
            const currentSrc = video.currentSrc || video.src;
            if (currentSrc) {
              decoderRecoverySeekRef.current = curT;
              video.pause();
              video.src = currentSrc;
              video.load();
            }
          }
        }
      } else {
        lastQualityCheckRef.current = { time: curT, frames: totalFrames, stagnantCount: 0 };
      }
    }, 900);

    return () => window.clearInterval(timer);
  }, [isPlaying, activeItem?.kind]);

  // Persist latest timestamp cleanly when closing window or navigating away
  useEffect(() => {
    const flushPosition = () => {
      const item = activeItemRef.current;
      if (!item || !settings.rememberPosition) return;
      const nextMap = upsertResumeEntry(
        resumeMapRef.current,
        item,
        currentTimeRef.current,
        durationRef.current
      );
      saveResumeMap(nextMap);
    };
    window.addEventListener('pagehide', flushPosition);
    return () => window.removeEventListener('pagehide', flushPosition);
  }, [settings.rememberPosition]);

  // Fullscreen listener & auto-hide timer management
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const scheduleFsHide = useCallback(
    (delayMs = 1800) => {
      window.clearTimeout(fsHideTimerRef.current);
      if (!isFullscreen || activeModal !== null || drawerOpen) {
        return;
      }
      fsHideTimerRef.current = window.setTimeout(() => {
        const hasOpenMenu = Boolean(
          document.querySelector('header [aria-expanded="true"], footer [aria-expanded="true"]')
        );
        if (fsPointerDownRef.current || hasOpenMenu) {
          scheduleFsHide(900);
          return;
        }
        setFsControlsVisible(false);
      }, delayMs);
    },
    [isFullscreen, activeModal, drawerOpen]
  );

  useEffect(() => {
    if (!isFullscreen) {
      window.clearTimeout(fsHideTimerRef.current);
      fsPointerDownRef.current = false;
      fsLastMouseRef.current = { x: -1, y: -1 };
      setFsControlsVisible(true);
      return;
    }

    if (activeModal !== null || drawerOpen) {
      window.clearTimeout(fsHideTimerRef.current);
      setFsControlsVisible(true);
      return;
    }

    scheduleFsHide(1000);

    const onWindowMouseMove = (e: MouseEvent) => {
      if (e.clientX === fsLastMouseRef.current.x && e.clientY === fsLastMouseRef.current.y) {
        return;
      }
      fsLastMouseRef.current = { x: e.clientX, y: e.clientY };
      setFsControlsVisible(true);
      scheduleFsHide(1800);
    };

    const onWindowPointerUp = () => {
      if (fsPointerDownRef.current) {
        fsPointerDownRef.current = false;
        scheduleFsHide(1800);
      }
    };

    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    window.addEventListener('pointerup', onWindowPointerUp, { passive: true });
    window.addEventListener('pointercancel', onWindowPointerUp, { passive: true });

    return () => {
      window.clearTimeout(fsHideTimerRef.current);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, [isFullscreen, activeModal, drawerOpen, scheduleFsHide]);

  // Revoke object URLs on unmount
  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      hlsRef.current?.destroy();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (!activeItemRef.current) return;
    pausedForSeekRef.current = false;
    isScrubbingRef.current = false;
    ensureContext();
    setIsPlaying((p) => !p);
  }, [ensureContext]);

  const handleStop = useCallback(() => {
    const item = activeItemRef.current;
    if (item) {
      recordResumePosition(item, currentTimeRef.current, durationRef.current);
    }
    window.clearTimeout(seekCoalesceTimerRef.current);
    seekCoalesceTimerRef.current = 0;
    window.clearTimeout(remuxSeekTimerRef.current);
    remuxSeekTimerRef.current = 0;
    clearBuffering();
    seekTargetRef.current = null;
    pendingDirectSeekRef.current = null;
    remuxLoadingRef.current = false;
    pausedForSeekRef.current = false;
    isScrubbingRef.current = false;
    directSeekBurstStartRef.current = 0;
    lastRemuxCommitAtRef.current = 0;
    setIsPlaying(false);
    lastUiTimeRef.current = -1;
    currentTimeRef.current = 0;
    setCurrentTime(0);
    remuxOffsetRef.current = 0;
    if (videoRef.current) {
      videoRef.current.pause();
      if (!usingRemuxRef.current) {
        videoRef.current.currentTime = 0;
      }
    }
    showToast('Stopped');
  }, [recordResumePosition, clearBuffering, showToast]);

  const handleSeek = useCallback(
    (timeSeconds: number, opts?: { scrubbing?: boolean }) => {
      const dur = durationRef.current;
      const item = activeItemRef.current;
      const clamped = Math.max(0, Math.min(dur || 0, timeSeconds));
      const scrubbing = Boolean(opts?.scrubbing);
      const wasScrubbing = isScrubbingRef.current;
      isScrubbingRef.current = scrubbing;

      seekTargetRef.current = clamped;
      lastUiTimeRef.current = clamped;
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);

      const chapter = findActiveChapter(chapters, clamped);
      triggerOsd(
        'seek',
        chapter ? chapter.title : 'Seek',
        `${formatDuration(clamped)} / ${formatDuration(dur)}`,
        dur > 0 ? (clamped / dur) * 100 : undefined
      );

      const video = videoRef.current;

      // For FFmpeg remux streams, first try instant in-memory seek inside already-buffered range (0ms, VLC-like)
      if (usingRemuxRef.current && window.electronAPI && item) {
        const localTarget = clamped - remuxOffsetRef.current;
        const canSeekInBuffer =
          Boolean(video) &&
          !remuxLoadingRef.current &&
          localTarget >= 0 &&
          isLocalTimeBuffered(video!, localTarget, 0.35);

        if (canSeekInBuffer && video) {
          window.clearTimeout(remuxSeekTimerRef.current);
          remuxSeekTimerRef.current = 0;
          const now = performance.now();
          if (scrubbing) {
            if (!video.paused) {
              pausedForSeekRef.current = true;
              video.pause();
            }
            pendingDirectSeekRef.current = localTarget;
            if (seekCoalesceTimerRef.current === 0) {
              seekCoalesceTimerRef.current = window.setTimeout(() => {
                seekCoalesceTimerRef.current = 0;
                const t = pendingDirectSeekRef.current;
                if (t !== null && !video.seeking) {
                  commitDirectSeek(video, t, { pauseBeforeSeek: true });
                }
              }, 100);
            }
            return;
          }

          if (
            !video.seeking &&
            seekCoalesceTimerRef.current === 0 &&
            now - lastDirectSeekCommitAtRef.current >= 65
          ) {
            commitDirectSeek(video, localTarget, { pauseBeforeSeek: false });
            return;
          }

          pendingDirectSeekRef.current = localTarget;
          window.clearTimeout(seekCoalesceTimerRef.current);
          const flushBufferedRemuxSeek = () => {
            seekCoalesceTimerRef.current = 0;
            const t = pendingDirectSeekRef.current;
            if (t === null) return;
            if (!video.seeking || video.readyState === 0) {
              commitDirectSeek(video, t, { pauseBeforeSeek: isScrubbingRef.current });
            } else {
              seekCoalesceTimerRef.current = window.setTimeout(flushBufferedRemuxSeek, 60);
            }
          };
          seekCoalesceTimerRef.current = window.setTimeout(
            flushBufferedRemuxSeek,
            wasScrubbing ? 0 : 55
          );
          return;
        }

        // Outside buffered window: pause old stream cleanly and spawn FFmpeg immediately on single seeks or coalesce bursts
        window.clearTimeout(seekCoalesceTimerRef.current);
        seekCoalesceTimerRef.current = 0;
        pendingDirectSeekRef.current = null;
        if (video && !video.paused) {
          pausedForSeekRef.current = true;
          video.pause();
        }
        const probeTarget = item.nativePath || item.url;
        const loadSeq = loadSeqRef.current;
        const remuxSeq = ++remuxSeqRef.current;
        const now = performance.now();

        const startRemuxAtTarget = () => {
          remuxSeekTimerRef.current = 0;
          remuxLoadingRef.current = true;
          lastRemuxCommitAtRef.current = performance.now();
          void window.electronAPI
            ?.getRemuxStreamUrl({
              source: probeTarget,
              startSeconds: clamped,
              audioStreamIndex: remuxAudioIndexRef.current,
              kind: item.kind,
            })
            .then((remuxUrl) => {
              if (loadSeq !== loadSeqRef.current || remuxSeq !== remuxSeqRef.current) return;
              const v = videoRef.current;
              if (!remuxUrl || !v) {
                remuxLoadingRef.current = false;
                return;
              }
              remuxOffsetRef.current = clamped;
              seekTargetRef.current = null;
              v.src = remuxUrl;
              v.load();
            });
        };

        window.clearTimeout(remuxSeekTimerRef.current);
        remuxSeekTimerRef.current = 0;

        if (!scrubbing) {
          scheduleBuffering(850);
        }

        const shouldCommitRemuxImmediately =
          wasScrubbing ||
          (!scrubbing &&
            !remuxLoadingRef.current &&
            now - lastRemuxCommitAtRef.current >= 220);

        if (shouldCommitRemuxImmediately) {
          startRemuxAtTarget();
        } else {
          const delayMs = scrubbing ? 280 : 130;
          remuxSeekTimerRef.current = window.setTimeout(startRemuxAtTarget, delayMs);
        }
        return;
      }

      if (!video) return;

      const now = performance.now();

      if (scrubbing) {
        if (!video.paused) {
          pausedForSeekRef.current = true;
          video.pause();
        }
        pendingDirectSeekRef.current = clamped;
        if (seekCoalesceTimerRef.current === 0) {
          seekCoalesceTimerRef.current = window.setTimeout(() => {
            seekCoalesceTimerRef.current = 0;
            const target = pendingDirectSeekRef.current;
            if (target !== null && !video.seeking) {
              const targetBuffered = isLocalTimeBuffered(video, target, 0.15);
              commitDirectSeek(video, target, {
                pauseBeforeSeek: true,
                useFastSeek: !targetBuffered,
              });
            }
          }, 110);
        }
        return;
      }

      const canSeekImmediately =
        !wasScrubbing &&
        !video.seeking &&
        seekCoalesceTimerRef.current === 0 &&
        now - lastDirectSeekCommitAtRef.current >= 65;

      if (canSeekImmediately) {
        directSeekBurstStartRef.current = 0;
        commitDirectSeek(video, clamped, { pauseBeforeSeek: false });
        return;
      }

      // Coalesce rapid slider releases & repeated ArrowRight bursts to prevent Chromium decoder deadlocks
      pendingDirectSeekRef.current = clamped;
      if (directSeekBurstStartRef.current === 0) {
        directSeekBurstStartRef.current = now;
      }

      // During a long continuous key hold (>280ms), commit an exact preview frame smoothly without keyframe snap-back
      if (now - directSeekBurstStartRef.current >= 280 && !video.seeking) {
        directSeekBurstStartRef.current = now;
        window.clearTimeout(seekCoalesceTimerRef.current);
        seekCoalesceTimerRef.current = 0;
        commitDirectSeek(video, clamped, { pauseBeforeSeek: false, useFastSeek: false });
        return;
      }

      if (wasScrubbing && video.seeking) {
        // Let onSeeked commit final exact seek immediately as soon as fastSeek finishes
        window.clearTimeout(seekCoalesceTimerRef.current);
        seekCoalesceTimerRef.current = 0;
        directSeekBurstStartRef.current = 0;
        pendingDirectSeekRef.current = clamped;
        return;
      }

      window.clearTimeout(seekCoalesceTimerRef.current);
      const flushCoalescedSeek = () => {
        seekCoalesceTimerRef.current = 0;
        directSeekBurstStartRef.current = 0;
        const target = pendingDirectSeekRef.current;
        if (target === null) return;
        if (!video.seeking || video.readyState === 0) {
          commitDirectSeek(video, target, { pauseBeforeSeek: isScrubbingRef.current });
        } else {
          // Safety re-arm if Chromium hasn't finished prior seek yet
          seekCoalesceTimerRef.current = window.setTimeout(flushCoalescedSeek, 90);
        }
      };
      seekCoalesceTimerRef.current = window.setTimeout(flushCoalescedSeek, wasScrubbing ? 0 : 50);
    },
    [chapters, commitDirectSeek, triggerOsd, scheduleBuffering]
  );

  const handleSetSpeed = useCallback(
    (rate: number) => {
      const clamped = Math.max(0.25, Math.min(4, Number(rate.toFixed(2))));
      setPlaybackRate(clamped);
      triggerOsd('speed', 'Playback Speed', `${clamped}×`);
    },
    [triggerOsd]
  );

  const handleShiftSubtitle = useCallback(
    (deltaMs: number) => {
      setSubtitleOffsetMs((prev) => {
        const next = prev + deltaMs;
        triggerOsd('subtitle', 'Subtitle Sync', `${next > 0 ? `+${next}` : next} ms`);
        return next;
      });
    },
    [triggerOsd]
  );

  const handleSelectAudioTrack = useCallback(
    (trackId: string) => {
      const track = audioTracks.find((t) => t.id === trackId);
      const item = activeItemRef.current;
      if (!track) return;
      setActiveAudioTrackId(trackId);
      triggerOsd('track', 'Audio Track', track.label);

      if (track.source === 'hls' || hlsRef.current) {
        if (hlsRef.current) {
          hlsRef.current.audioTrack = track.index;
        }
        return;
      }

      if (track.source === 'native') {
        selectNativeAudioTrack(videoRef.current, track.index);
        return;
      }

      if (window.electronAPI && item) {
        const pos = currentTimeRef.current;
        const loadSeq = loadSeqRef.current;
        const remuxSeq = ++remuxSeqRef.current;
        remuxAudioIndexRef.current = track.index;
        usingRemuxRef.current = true;
        remuxLoadingRef.current = true;
        scheduleBuffering(220);
        void window.electronAPI
          .getRemuxStreamUrl({
            source: item.nativePath || item.url,
            startSeconds: pos,
            audioStreamIndex: track.index,
            kind: item.kind,
          })
          .then((remuxUrl) => {
            if (loadSeq !== loadSeqRef.current || remuxSeq !== remuxSeqRef.current) return;
            const video = videoRef.current;
            if (!remuxUrl || !video) {
              remuxLoadingRef.current = false;
              return;
            }
            remuxOffsetRef.current = pos;
            video.src = remuxUrl;
            video.load();
          });
        return;
      }

      selectNativeAudioTrack(videoRef.current, track.index);
    },
    [audioTracks, triggerOsd, scheduleBuffering]
  );

  const handleCycleAudioTrack = useCallback(() => {
    if (audioTracks.length === 0) {
      triggerOsd('track', 'Audio Track', 'Default audio output');
      return;
    }
    if (audioTracks.length === 1) {
      triggerOsd('track', 'Audio Track', `${audioTracks[0].label} (only track)`);
      return;
    }
    const next = getNextAudioTrack(audioTracks, activeAudioTrackId);
    if (next) {
      handleSelectAudioTrack(next.id);
    }
  }, [audioTracks, activeAudioTrackId, handleSelectAudioTrack, triggerOsd]);

  const handleSelectSubtitleTrack = useCallback(
    async (trackId: string | null) => {
      if (trackId === null) {
        setActiveSubtitleTrackId(null);
        setSettings((prev) => ({
          ...prev,
          subtitleStyle: { ...prev.subtitleStyle, enabled: false },
        }));
        if (hlsRef.current) {
          hlsRef.current.subtitleTrack = -1;
        }
        triggerOsd('subtitle', 'Subtitles', 'Off');
        return;
      }

      const track = subtitleTracks.find((t) => t.id === trackId);
      if (!track) return;
      setActiveSubtitleTrackId(trackId);
      setSettings((prev) => ({
        ...prev,
        subtitleStyle: { ...prev.subtitleStyle, enabled: true },
      }));

      if (track.source === 'hls' && hlsRef.current) {
        hlsRef.current.subtitleTrack = track.index;
        triggerOsd('track', 'Subtitles', track.label);
        return;
      }

      if (track.source === 'embedded' && window.electronAPI && activeItem) {
        const srtText = await window.electronAPI.extractSubtitleTrack({
          source: activeItem.nativePath || activeItem.url,
          subtitleStreamIndex: track.index,
        });
        if (srtText) {
          const cues = parseSubtitleText(srtText, `${track.label}.srt`);
          setSubtitles(cues);
          setSubtitleFileName(track.label);
          setSubtitleOffsetMs(0);
          triggerOsd('track', 'Subtitles', track.label);
        } else {
          showToast('Could not extract embedded subtitle track (bitmap subtitles need OCR)');
        }
        return;
      }

      triggerOsd('track', 'Subtitles', track.label);
    },
    [subtitleTracks, activeItem, showToast, triggerOsd]
  );

  const handleReorderQueue = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => reorderQueue(prev, fromIndex, toIndex));
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      rootRef.current?.requestFullscreen().catch(() => undefined);
    }
  }, []);

  const handleToggleAlwaysOnTop = useCallback(() => {
    setAlwaysOnTop((prev) => {
      const next = !prev;
      if (window.electronAPI?.setAlwaysOnTop) {
        void window.electronAPI.setAlwaysOnTop(next);
      }
      triggerOsd('info', 'Always on Top', next ? 'Pinned' : 'Off');
      return next;
    });
  }, [triggerOsd]);

  const handleToggleMiniMode = useCallback(() => {
    setMiniMode((prev) => {
      const next = !prev;
      if (next) {
        setDrawerOpen(false);
        setAlwaysOnTop(true);
      } else {
        setAlwaysOnTop(false);
      }
      if (window.electronAPI?.setMiniMode) {
        void window.electronAPI.setMiniMode(next);
      }
      triggerOsd('info', 'Mini-Player', next ? 'Compact' : 'Standard');
      return next;
    });
  }, [triggerOsd]);

  const handleTogglePiP = useCallback(() => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => undefined);
    } else {
      video.requestPictureInPicture().catch(() => showToast('PiP unavailable for this source'));
    }
  }, [showToast]);

  const handleSnapshot = useCallback(() => {
    if (!activeItem) return;
    const canvas = document.createElement('canvas');
    const video = videoRef.current;
    if (video && video.videoWidth > 0) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `${activeItem.title.replace(/\s+/g, '_')}_snapshot.png`;
        a.click();
        showToast('Snapshot saved');
      } catch {
        showToast('Snapshot blocked by remote stream CORS policy');
      }
    }
  }, [activeItem, showToast]);

  const handleDownloadBuildKit = useCallback(async () => {
    if (!showBuildKit || buildKitProgress !== null) return;
    setBuildKitProgress(0);
    try {
      const res = await fetch('/api/build-kit/info', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const infoCt = res.headers.get('content-type') || '';
      if (!res.ok || !infoCt.includes('application/json')) {
        showToast('Build Kit server unavailable');
        return;
      }
      const info = (await res.json()) as BuildKitInfoResponse;
      setBuildKitInfo(info);

      if (!info.ready || info.sizeBytes < 1024 * 1024) {
        showToast('Build Kit archive is not ready yet');
        return;
      }

      const chunkSize = Math.min(info.chunkSizeBytes || 8 * 1024 * 1024, 8 * 1024 * 1024);
      const chunks: ArrayBuffer[] = [];
      let downloaded = 0;

      while (downloaded < info.sizeBytes) {
        const expectedLen = Math.min(chunkSize, info.sizeBytes - downloaded);
        const chunkRes = await fetch(
          `/api/build-kit/chunk?offset=${downloaded}&length=${expectedLen}`,
          {
            credentials: 'same-origin',
            cache: 'no-store',
          }
        );
        const chunkCt = (chunkRes.headers.get('content-type') || '').toLowerCase();
        if (!chunkRes.ok || chunkCt.includes('text/html')) {
          throw new Error('Server or proxy interrupted binary chunk transfer');
        }
        const buf = await chunkRes.arrayBuffer();
        if (buf.byteLength !== expectedLen) {
          throw new Error(
            `Chunk size mismatch at offset ${downloaded}: expected ${expectedLen}, got ${buf.byteLength}`
          );
        }
        if (downloaded === 0) {
          const header = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
          if (
            header.length < 4 ||
            header[0] !== 0x50 ||
            header[1] !== 0x4b ||
            header[2] !== 0x03 ||
            header[3] !== 0x04
          ) {
            throw new Error('Received payload is not a valid ZIP archive');
          }
        }
        chunks.push(buf);
        downloaded += buf.byteLength;
        setBuildKitProgress(Math.min(100, Math.round((downloaded / info.sizeBytes) * 100)));
      }

      const zipBlob = new Blob(chunks, { type: 'application/zip' });
      if (zipBlob.size !== info.sizeBytes || zipBlob.size < 1024 * 1024) {
        throw new Error(`Incomplete Build Kit download (${zipBlob.size} bytes)`);
      }

      const blobUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = info.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      showToast(`Saved ${info.filename} (${info.sizeFormatted})`);
    } catch (err) {
      showToast(
        err instanceof Error ? `Download failed: ${err.message}` : 'Failed to download Build Kit'
      );
    } finally {
      setBuildKitProgress(null);
    }
  }, [showBuildKit, buildKitProgress, showToast]);

  const ingestLocalFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const addedMedia: MediaItem[] = [];
      let loadedSubtitle = false;

      for (const file of files) {
        const ext = getExtension(file.name);
        if (SUBTITLE_EXTENSIONS.has(ext)) {
          const text = await file.text();
          const cues = parseSubtitleText(text, file.name);
          if (cues.length > 0) {
            setSubtitles(cues);
            setSubtitleFileName(file.name);
            setSubtitleOffsetMs(0);
            setSettings((prev) => ({
              ...prev,
              subtitleStyle: { ...prev.subtitleStyle, enabled: true },
            }));
            setSubtitleTracks((prev) => {
              const filtered = prev.filter((t) => t.id !== 'external-file');
              return [
                {
                  id: 'external-file',
                  index: 0,
                  label: `${file.name} (External)`,
                  source: 'external',
                },
                ...filtered,
              ];
            });
            setActiveSubtitleTrackId('external-file');
            loadedSubtitle = true;
            triggerOsd('subtitle', 'Subtitle Loaded', file.name);
          } else {
            showToast(`No valid cues found in ${file.name}`);
          }
          continue;
        }

        if (ext === 'm3u' || ext === 'm3u8') {
          const text = await file.text();
          const entries = parseM3uPlaylist(text);
          if (entries.length > 0) {
            entries.forEach((entry) => {
              addedMedia.push({
                id: `m3u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                title: entry.title,
                kind: detectMediaKind(entry.url),
                sourceType: 'stream',
                url: entry.url,
                duration: entry.duration,
                formatLabel: getFormatLabel(entry.url),
                addedAt: Date.now(),
              });
            });
            continue;
          }
        }

        const nativePath = window.electronAPI?.getPathForFile?.(file) || undefined;
        const url = nativePath
          ? `file://${nativePath.replace(/\\/g, '/')}`
          : URL.createObjectURL(file);
        if (!nativePath) {
          blobUrlsRef.current.push(url);
        }
        addedMedia.push({
          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: deriveTitleFromSource(file.name),
          kind: detectMediaKind(file.name, file.type),
          sourceType: 'local',
          url,
          nativePath,
          duration: 0,
          formatLabel: getFormatLabel(file.name, file.type),
          fileSize: formatFileSize(file.size),
          addedAt: Date.now(),
        });
      }

      if (addedMedia.length > 0) {
        ensureContext();
        setQueue((prev) => [...prev, ...addedMedia]);
        setActiveId(addedMedia[0].id);
        setIsPlaying(true);
        if (settings.autoCollapseDrawer) {
          setDrawerOpen(false);
        }
        showToast(
          `Added ${addedMedia.length} item${addedMedia.length > 1 ? 's' : ''} to queue`
        );
      } else if (loadedSubtitle) {
        setDrawerOpen(true);
        setDrawerTab('subtitles');
      }
    },
    [showToast, triggerOsd, ensureContext, settings.autoCollapseDrawer]
  );

  const handleOpenLocalFiles = useCallback(async () => {
    ensureContext();
    if (window.electronAPI) {
      const files = await window.electronAPI.openMediaDialog();
      if (files.length === 0) return;
      const items: MediaItem[] = files.map((f) => ({
        id: `win-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: deriveTitleFromSource(f.name),
        kind: detectMediaKind(f.name),
        sourceType: 'local',
        url: `file://${f.path.replace(/\\/g, '/')}`,
        nativePath: f.path,
        duration: 0,
        formatLabel: getFormatLabel(f.name),
        fileSize: formatFileSize(f.size),
        addedAt: Date.now(),
      }));
      setQueue((prev) => [...prev, ...items]);
      setActiveId(items[0].id);
      setIsPlaying(true);
      if (settings.autoCollapseDrawer) {
        setDrawerOpen(false);
      }
      showToast(`Opened ${items.length} file${items.length > 1 ? 's' : ''}`);
      return;
    }
    mediaInputRef.current?.click();
  }, [showToast, ensureContext, settings.autoCollapseDrawer]);

  const handleOpenSubtitleFile = useCallback(async () => {
    if (window.electronAPI) {
      const sub = await window.electronAPI.openSubtitleDialog();
      if (!sub) return;
      const cues = parseSubtitleText(sub.content, sub.name);
      if (cues.length > 0) {
        setSubtitles(cues);
        setSubtitleFileName(sub.name);
        setSubtitleOffsetMs(0);
        setSettings((prev) => ({
          ...prev,
          subtitleStyle: { ...prev.subtitleStyle, enabled: true },
        }));
        setSubtitleTracks((prev) => {
          const filtered = prev.filter((t) => t.id !== 'external-file');
          return [
            {
              id: 'external-file',
              index: 0,
              label: `${sub.name} (External)`,
              source: 'external',
            },
            ...filtered,
          ];
        });
        setActiveSubtitleTrackId('external-file');
        setDrawerOpen(true);
        setDrawerTab('subtitles');
        triggerOsd('subtitle', 'Subtitle Loaded', sub.name);
      }
      return;
    }
    subtitleInputRef.current?.click();
  }, [triggerOsd]);

  const handlePlayStream = useCallback(
    (stream: CloudStream) => {
      ensureContext();
      const item: MediaItem = {
        id: `stream-item-${Date.now()}`,
        title: stream.name,
        subtitle: `${stream.protocol} · ${stream.category}`,
        kind: stream.kind,
        sourceType: 'stream',
        url: stream.url,
        duration: 0,
        formatLabel: getFormatLabel(stream.url),
        isLive: stream.isLive,
        addedAt: Date.now(),
      };
      setQueue((prev) => [...prev, item]);
      setActiveId(item.id);
      setIsPlaying(true);
      if (settings.autoCollapseDrawer) {
        setDrawerOpen(false);
      }
      showToast(`Connecting to ${stream.name}`);
    },
    [showToast, ensureContext, settings.autoCollapseDrawer]
  );

  const handleEnqueueStream = useCallback(
    (stream: CloudStream) => {
      const item: MediaItem = {
        id: `stream-item-${Date.now()}`,
        title: stream.name,
        subtitle: `${stream.protocol} · ${stream.category}`,
        kind: stream.kind,
        sourceType: 'stream',
        url: stream.url,
        duration: 0,
        formatLabel: getFormatLabel(stream.url),
        isLive: stream.isLive,
        addedAt: Date.now(),
      };
      setQueue((prev) => [...prev, item]);
      showToast(`Queued ${stream.name}`);
    },
    [showToast]
  );

  const handleConnectStreamFromModal = useCallback(
    (stream: CloudStream, saveBookmark: boolean) => {
      if (saveBookmark) {
        setStreams((prev) => [stream, ...prev]);
      }
      handlePlayStream(stream);
      if (!settings.autoCollapseDrawer) {
        setDrawerTab('cloud');
        setDrawerOpen(true);
      }
    },
    [handlePlayStream, settings.autoCollapseDrawer]
  );

  const handleExportSubtitles = useCallback(
    (format: 'srt' | 'vtt') => {
      if (subtitles.length === 0) return;
      const base = (subtitleFileName || activeItem?.title || 'subtitles')
        .replace(/\.(srt|vtt|ass|ssa).*$/i, '')
        .replace(/\s+/g, '_');
      const output =
        format === 'srt'
          ? serializeSrt(subtitles, subtitleOffsetMs)
          : serializeVtt(subtitles, subtitleOffsetMs);
      triggerDownload(`${base}_synced.${format}`, output);
      showToast(`Exported synced ${format.toUpperCase()}`);
    },
    [subtitles, subtitleFileName, activeItem, subtitleOffsetMs, showToast]
  );

  const handleUpdateSubtitleStyle = useCallback((patch: Partial<SubtitleStyle>) => {
    setSettings((prev) => ({
      ...prev,
      subtitleStyle: { ...prev.subtitleStyle, ...patch },
    }));
  }, []);

  const handleApplyEqPreset = useCallback(
    (presetId: string) => {
      const preset = EQ_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setEq((prev) => ({
        ...prev,
        presetId: preset.id,
        preamp: preset.preamp,
        bands: [...preset.bands],
      }));
      showToast(`Equalizer: ${preset.name}`);
    },
    [showToast]
  );

  const handleCycleRepeat = useCallback(() => {
    setRepeat((prev) => {
      const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      triggerOsd('info', 'Repeat Mode', next === 'off' ? 'Off' : next === 'all' ? 'All' : 'One');
      return next;
    });
  }, [triggerOsd]);

  const handleCycleABLoop = useCallback(() => {
    const cur = currentTimeRef.current;
    if (loopA === null) {
      setLoopA(cur);
      triggerOsd('info', 'Loop Point A', formatDuration(cur));
    } else if (loopB === null) {
      if (cur <= loopA + 0.5) {
        setLoopA(null);
        triggerOsd('info', 'A–B Loop', 'Cleared');
      } else {
        setLoopB(cur);
        triggerOsd('info', 'A–B Loop', `${formatDuration(loopA)} → ${formatDuration(cur)}`);
      }
    } else {
      setLoopA(null);
      setLoopB(null);
      triggerOsd('info', 'A–B Loop', 'Cleared');
    }
  }, [loopA, loopB, triggerOsd]);

  const handleToggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      triggerOsd(
        'mute',
        next ? 'Muted' : 'Unmuted',
        undefined,
        next ? 0 : (volumeRef.current / 2) * 100
      );
      return next;
    });
  }, [triggerOsd]);

  const handleResetSubtitle = useCallback(() => {
    setSubtitleOffsetMs(0);
    triggerOsd('subtitle', 'Subtitle Sync', '0 ms');
  }, [triggerOsd]);

  const handleOpenDrawerTab = useCallback((tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  }, []);

  const handleToggleDrawer = useCallback(() => {
    setDrawerOpen((d) => !d);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  const handleCloseModal = useCallback(() => {
    setActiveModal(null);
  }, []);

  const handleOpenStreamModal = useCallback(() => {
    setActiveModal('stream');
  }, []);

  const handleOpenVideoFxModal = useCallback(() => {
    setActiveModal('videoFx');
  }, []);

  const handleOpenLocalFilesSync = useCallback(() => {
    void handleOpenLocalFiles();
  }, [handleOpenLocalFiles]);

  const handleOpenSubtitleFileSync = useCallback(() => {
    void handleOpenSubtitleFile();
  }, [handleOpenSubtitleFile]);

  const handleDownloadBuildKitSync = useCallback(() => {
    void handleDownloadBuildKit();
  }, [handleDownloadBuildKit]);

  const handleStageInteract = useCallback(() => {
    ensureContext();
    setDrawerOpen((open) => (settings.autoCollapseDrawer && open ? false : open));
  }, [ensureContext, settings.autoCollapseDrawer]);

  const handleSelectMedia = useCallback(
    (id: string) => {
      ensureContext();
      const item = activeItemRef.current;
      if (item) {
        recordResumePosition(item, currentTimeRef.current, durationRef.current);
      }
      setActiveId(id);
      setIsPlaying(true);
      if (settings.autoCollapseDrawer) {
        setDrawerOpen(false);
      }
    },
    [ensureContext, recordResumePosition, settings.autoCollapseDrawer]
  );

  const handleRemoveMedia = useCallback(
    (id: string) => {
      setQueue((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeItemRef.current?.id === id) {
          setActiveId(next[0]?.id ?? null);
          setIsPlaying(false);
        }
        return next;
      });
    },
    []
  );

  const handleClearQueue = useCallback(() => {
    setQueue([]);
    setActiveId(null);
    setIsPlaying(false);
  }, []);

  const handleSyncCueToNow = useCallback(
    (cueStartMs: number) => {
      const offset = calculateSyncOffsetMs(cueStartMs, currentTimeRef.current * 1000);
      setSubtitleOffsetMs(offset);
      triggerOsd('subtitle', 'Synced Cue', `${offset > 0 ? `+${offset}` : offset} ms`);
    },
    [triggerOsd]
  );

  const handleDeleteStream = useCallback(
    (id: string) => {
      setStreams((prev) => prev.filter((s) => s.id !== id));
      showToast('Removed saved stream');
    },
    [showToast]
  );

  const handleUpdateEq = useCallback((patch: Partial<AudioEqState>) => {
    setEq((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleVolumeChange = useCallback(
    (v: number) => {
      setVolume(v);
      if (v > 0) setMuted(false);
      triggerOsd('volume', 'Volume', `${Math.round(v * 100)}%`, (v / 2) * 100);
    },
    [triggerOsd]
  );

  const handleWheelAdjustVolume = useCallback(
    (deltaY: number) => {
      if (!Number.isFinite(deltaY) || deltaY === 0) return;

      // Immediate 5% step for discrete mouse wheel notches; smooth accumulation for precision trackpads
      let steps = 0;
      if (Math.abs(deltaY) >= 30) {
        steps = deltaY < 0 ? 1 : -1;
        wheelAccumRef.current = 0;
      } else {
        wheelAccumRef.current += deltaY;
        if (Math.abs(wheelAccumRef.current) >= 36) {
          steps = wheelAccumRef.current < 0 ? 1 : -1;
          wheelAccumRef.current = 0;
        }
      }

      window.clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = window.setTimeout(() => {
        wheelAccumRef.current = 0;
      }, 240);

      if (steps === 0) return;

      setVolume((prev) => {
        const next = Math.max(0, Math.min(2, Number((prev + steps * 0.05).toFixed(2))));
        triggerOsd('volume', 'Volume', `${Math.round(next * 100)}%`, (next / 2) * 100);
        if (next > 0) setMuted(false);
        return next;
      });
    },
    [triggerOsd]
  );

  const handleToggleShuffle = useCallback(() => {
    setShuffle((s) => !s);
  }, []);

  const handleToggleSubtitles = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.subtitleStyle.enabled;
      triggerOsd('subtitle', 'Subtitles', next ? 'On' : 'Off');
      return {
        ...prev,
        subtitleStyle: { ...prev.subtitleStyle, enabled: next },
      };
    });
  }, [triggerOsd]);

  const handleSelectSubtitleTrackSync = useCallback(
    (id: string | null) => {
      void handleSelectSubtitleTrack(id);
    },
    [handleSelectSubtitleTrack]
  );

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    showToast('Preferences reset to defaults');
  }, [showToast]);

  const handleUpdateVideoFx = useCallback((patch: Partial<VideoEffects>) => {
    setVideoFx((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetVideoFx = useCallback(() => {
    setVideoFx(DEFAULT_VIDEO_FX);
    showToast('Video adjustments reset');
  }, [showToast]);

  const handleImportM3uFile = useCallback(() => {
    m3uInputRef.current?.click();
  }, []);

  // Global VLC-familiar keyboard shortcuts (ref-backed so listener never churns during playback)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (activeModal) setActiveModal(null);
        return;
      }

      if (inInput) return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          handleTogglePlay();
          break;
        case 's':
        case 'S':
          handleStop();
          break;
        case 'm':
        case 'M':
          handleToggleMute();
          break;
        case 'f':
        case 'F':
        case 'F11':
          e.preventDefault();
          handleToggleFullscreen();
          break;
        case 'w':
        case 'W':
          handleToggleMiniMode();
          break;
        case 't':
        case 'T':
          handleToggleAlwaysOnTop();
          break;
        case 'ArrowRight': {
          e.preventDefault();
          const baseTime = seekTargetRef.current ?? currentTimeRef.current;
          handleSeek(baseTime + seekStepRef.current);
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          const baseTime = seekTargetRef.current ?? currentTimeRef.current;
          handleSeek(baseTime - seekStepRef.current);
          break;
        }
        case 'ArrowUp':
          e.preventDefault();
          setVolume((v) => {
            const next = Math.min(2, Number((v + 0.05).toFixed(2)));
            triggerOsd('volume', 'Volume', `${Math.round(next * 100)}%`, (next / 2) * 100);
            return next;
          });
          setMuted(false);
          break;
        case 'ArrowDown':
          e.preventDefault();
          setVolume((v) => {
            const next = Math.max(0, Number((v - 0.05).toFixed(2)));
            triggerOsd('volume', 'Volume', `${Math.round(next * 100)}%`, (next / 2) * 100);
            return next;
          });
          break;
        case 'g':
        case 'G':
          handleShiftSubtitle(-50);
          break;
        case 'h':
        case 'H':
          handleShiftSubtitle(50);
          break;
        case '[':
          handleSetSpeed(playbackRateRef.current - 0.25);
          break;
        case ']':
          handleSetSpeed(playbackRateRef.current + 0.25);
          break;
        case 'l':
        case 'L':
          handleCycleRepeat();
          break;
        case 'b':
        case 'B':
          handleCycleAudioTrack();
          break;
        case 'p':
        case 'P':
          setDrawerOpen((d) => !d);
          break;
        case 'n':
        case 'N':
          handleNext();
          break;
        case 'o':
        case 'O':
          void handleOpenLocalFiles();
          break;
        case '?':
          setActiveModal('shortcuts');
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeModal,
    handleTogglePlay,
    handleStop,
    handleToggleMute,
    handleToggleFullscreen,
    handleToggleMiniMode,
    handleToggleAlwaysOnTop,
    handleSeek,
    handleShiftSubtitle,
    handleSetSpeed,
    handleCycleRepeat,
    handleCycleAudioTrack,
    handleNext,
    handleOpenLocalFiles,
    triggerOsd,
  ]);

  // Native window control actions (Electron IPC with clean Web Preview behavior)
  const handleMinimize = useCallback(() => {
    if (window.electronAPI) {
      void window.electronAPI.minimize();
    } else {
      showToast('Minimize works inside the native Windows desktop app');
    }
  }, [showToast]);

  const handleToggleMaximize = useCallback(() => {
    if (window.electronAPI) {
      void window.electronAPI.toggleMaximize().then(setIsMaximized);
    } else {
      handleToggleFullscreen();
    }
  }, [handleToggleFullscreen]);

  const handleClose = useCallback(() => {
    if (window.electronAPI) {
      void window.electronAPI.close();
    } else {
      showToast('Close window works inside the native Windows desktop app');
    }
  }, [showToast]);

  const canPiP =
    typeof document !== 'undefined' &&
    Boolean(document.pictureInPictureEnabled) &&
    Boolean(activeItem && activeItem.kind === 'video');

  const compactStage =
    miniMode || displayProfile.viewportWidth < 380 || displayProfile.viewportHeight < 280;
  const hideStageCursor =
    isFullscreen && !fsControlsVisible && activeModal === null && !drawerOpen;
  const subtitleLiftPx = isFullscreen && fsControlsVisible ? 88 : 0;

  return (
    <div
      ref={rootRef}
      data-playing={isPlaying ? 'true' : 'false'}
      data-mini-mode={miniMode ? 'true' : 'false'}
      data-always-on-top={alwaysOnTop ? 'true' : 'false'}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      onMouseLeave={
        isFullscreen
          ? () => {
              if (!fsPointerDownRef.current && activeModal === null && !drawerOpen) {
                window.clearTimeout(fsHideTimerRef.current);
                setFsControlsVisible(false);
              }
            }
          : undefined
      }
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        if (e.dataTransfer.files?.length > 0) {
          void ingestLocalFiles(e.dataTransfer.files);
        }
      }}
      className={`relative flex h-screen w-screen flex-col overflow-hidden ${
        isFullscreen ? 'bg-black' : 'bg-[var(--bg-canvas)]'
      } text-[var(--text-primary)]`}
    >
      {/* Hidden Web file pickers */}
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,.mkv,.avi,.flv,.wmv,.ts,.m2ts,.m3u,.m3u8,.srt,.vtt,.ass,.ssa"
        onChange={(e) => {
          if (e.target.files) void ingestLocalFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={subtitleInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        onChange={(e) => {
          if (e.target.files) void ingestLocalFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={m3uInputRef}
        type="file"
        accept=".m3u,.m3u8"
        onChange={(e) => {
          if (e.target.files) void ingestLocalFiles(e.target.files);
          e.target.value = '';
          setActiveModal(null);
        }}
        className="hidden"
      />

      {/* Custom Frameless Native Desktop Title Bar (auto-hides in Fullscreen like VLC) */}
      <div
        onPointerDown={
          isFullscreen
            ? () => {
                fsPointerDownRef.current = true;
                window.clearTimeout(fsHideTimerRef.current);
              }
            : undefined
        }
        className={
          isFullscreen
            ? `fixed inset-x-0 top-0 z-40 transition-all duration-200 ${
                fsControlsVisible
                  ? 'translate-y-0 opacity-100'
                  : '-translate-y-full opacity-0 pointer-events-none'
              }`
            : 'shrink-0'
        }
      >
        <TitleBar
          currentTitle={activeItem?.title ?? ''}
          isMaximized={isMaximized}
          isFullscreen={isFullscreen}
          miniMode={miniMode}
          alwaysOnTop={alwaysOnTop}
          showBuildKit={showBuildKit}
          buildKitSizeLabel={buildKitInfo?.ready ? buildKitInfo.sizeFormatted : ''}
          buildKitProgress={buildKitProgress}
          onMinimize={handleMinimize}
          onToggleMaximize={handleToggleMaximize}
          onClose={handleClose}
          onToggleMiniMode={handleToggleMiniMode}
          onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
          onOpenLocalFiles={handleOpenLocalFilesSync}
          onOpenSubtitleFile={handleOpenSubtitleFileSync}
          onDownloadBuildKit={handleDownloadBuildKitSync}
          onOpenModal={setActiveModal}
          onOpenDrawerTab={handleOpenDrawerTab}
          onToggleDrawer={handleToggleDrawer}
          onTogglePlay={handleTogglePlay}
          onStop={handleStop}
          onNext={handleNext}
          onPrevious={handlePrevious}
          onToggleFullscreen={handleToggleFullscreen}
          onShiftSubtitle={handleShiftSubtitle}
          onResetSubtitle={handleResetSubtitle}
          onSetSpeed={handleSetSpeed}
          onSnapshot={handleSnapshot}
          onToggleMute={handleToggleMute}
          audioTracks={audioTracks}
          activeAudioTrackId={activeAudioTrackId}
          onSelectAudioTrack={handleSelectAudioTrack}
          onCycleAudioTrack={handleCycleAudioTrack}
        />
      </div>

      {/* Main Split Workspace: Stage + Collapsible Side Drawer */}
      <main className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <PlayerStage
          videoRef={videoRef}
          analyserRef={analyserRef}
          activeItem={activeItem}
          isPlaying={isPlaying}
          isBuffering={isBuffering}
          mediaError={mediaError}
          isDraggingFile={isDraggingFile}
          activeCue={activeCue}
          subtitleStyle={settings.subtitleStyle}
          videoFx={videoFx}
          showVisualizer={settings.showVisualizer}
          lightweightMode={settings.lightweightMode}
          compactStage={compactStage}
          isFullscreen={isFullscreen}
          hideCursor={hideStageCursor}
          subtitleLiftPx={subtitleLiftPx}
          useCors={shouldUseCors}
          stageOsd={stageOsd}
          showBuildKit={showBuildKit}
          buildKitInfo={buildKitInfo}
          buildKitProgress={buildKitProgress}
          onTogglePlay={handleTogglePlay}
          onStageInteract={handleStageInteract}
          onWheelAdjustVolume={handleWheelAdjustVolume}
          onOpenLocalFiles={handleOpenLocalFilesSync}
          onOpenStreamModal={handleOpenStreamModal}
          onToggleFullscreen={handleToggleFullscreen}
          onDownloadBuildKit={handleDownloadBuildKitSync}
        />

        <SidePanel
          open={drawerOpen && !miniMode}
          isOverlay={displayProfile.autoOverlayDrawer}
          widthPx={displayProfile.drawerWidth}
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          onClose={handleCloseDrawer}
          onPointerInsideChange={handlePanelPointerChange}
          queue={queue}
          activeId={activeId}
          resumeMap={resumeMap}
          onSelectMedia={handleSelectMedia}
          onRemoveMedia={handleRemoveMedia}
          onReorderQueue={handleReorderQueue}
          onClearQueue={handleClearQueue}
          onOpenLocalFiles={handleOpenLocalFilesSync}
          subtitles={subtitles}
          subtitleFileName={subtitleFileName}
          subtitleOffsetMs={subtitleOffsetMs}
          subtitleStyle={settings.subtitleStyle}
          activeCueId={activeCue?.id ?? null}
          currentTime={drawerOpen && drawerTab === 'subtitles' ? currentTime : 0}
          onLoadSubtitleFile={handleOpenSubtitleFileSync}
          onShiftSubtitle={handleShiftSubtitle}
          onSetSubtitleOffset={setSubtitleOffsetMs}
          onSyncCueToNow={handleSyncCueToNow}
          onUpdateSubtitleStyle={handleUpdateSubtitleStyle}
          onSeekToSeconds={handleSeek}
          onExportSubtitles={handleExportSubtitles}
          streams={streams}
          onPlayStream={handlePlayStream}
          onEnqueueStream={handleEnqueueStream}
          onDeleteStream={handleDeleteStream}
          onOpenAddStreamModal={handleOpenStreamModal}
          audioTracks={audioTracks}
          activeAudioTrackId={activeAudioTrackId}
          onSelectAudioTrack={handleSelectAudioTrack}
          onCycleAudioTrack={handleCycleAudioTrack}
          eq={eq}
          onUpdateEq={handleUpdateEq}
          onApplyEqPreset={handleApplyEqPreset}
        />

        {/* Transient Action Feedback Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed right-5 top-14 z-50 rounded-lg border border-[var(--border-strong)] bg-[#25282e]/95 px-3 py-1.5 text-[12px] font-medium text-[#f1f2f4] shadow-xl shadow-black/50"
          >
            {toast}
          </div>
        )}
      </main>

      {/* Bottom Transport Control Bar (auto-hides in Fullscreen like VLC) */}
      <div
        onPointerDown={
          isFullscreen
            ? () => {
                fsPointerDownRef.current = true;
                window.clearTimeout(fsHideTimerRef.current);
              }
            : undefined
        }
        className={
          isFullscreen
            ? `fixed inset-x-0 bottom-0 z-40 transition-all duration-200 ${
                fsControlsVisible
                  ? 'translate-y-0 opacity-100'
                  : 'translate-y-full opacity-0 pointer-events-none'
              }`
            : 'shrink-0'
        }
      >
        <ControlBar
          isPlaying={isPlaying}
          isLive={Boolean(activeItem?.isLive)}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          muted={muted}
          playbackRate={playbackRate}
          repeat={repeat}
          shuffle={shuffle}
          loopA={loopA}
          loopB={loopB}
          subtitlesEnabled={settings.subtitleStyle.enabled}
          subtitleOffsetMs={subtitleOffsetMs}
          isFullscreen={isFullscreen}
          drawerOpen={drawerOpen}
          compact={displayProfile.compactTransport || miniMode}
          canPiP={canPiP}
          chapters={chapters}
          audioTracks={audioTracks}
          activeAudioTrackId={activeAudioTrackId}
          subtitleTracks={subtitleTracks}
          activeSubtitleTrackId={activeSubtitleTrackId}
          onSelectAudioTrack={handleSelectAudioTrack}
          onCycleAudioTrack={handleCycleAudioTrack}
          onSelectSubtitleTrack={handleSelectSubtitleTrackSync}
          onLoadSubtitleFile={handleOpenSubtitleFileSync}
          onTogglePlay={handleTogglePlay}
          onStop={handleStop}
          onPrevious={handlePrevious}
          onNext={handleNext}
          onSeek={handleSeek}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
          onSetSpeed={handleSetSpeed}
          onCycleRepeat={handleCycleRepeat}
          onToggleShuffle={handleToggleShuffle}
          onCycleABLoop={handleCycleABLoop}
          onToggleSubtitles={handleToggleSubtitles}
          onOpenVideoFx={handleOpenVideoFxModal}
          onTogglePiP={handleTogglePiP}
          onToggleFullscreen={handleToggleFullscreen}
          onToggleDrawer={handleToggleDrawer}
          onWheelAdjustVolume={handleWheelAdjustVolume}
        />
      </div>

      {/* Dialog Modals */}
      <Modals
        activeModal={activeModal}
        onClose={handleCloseModal}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onResetSettings={handleResetSettings}
        displayProfile={displayProfile}
        videoFx={videoFx}
        onUpdateVideoFx={handleUpdateVideoFx}
        onResetVideoFx={handleResetVideoFx}
        onConnectStream={handleConnectStreamFromModal}
        onImportM3uFile={handleImportM3uFile}
        showBuildKit={showBuildKit}
        buildKitInfo={buildKitInfo}
        buildKitProgress={buildKitProgress}
        onDownloadBuildKit={handleDownloadBuildKitSync}
      />
    </div>
  );
}
