/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { TitleBar } from './components/TitleBar';
import { PlayerStage } from './components/PlayerStage';
import { ControlBar } from './components/ControlBar';
import { SidePanel } from './components/SidePanel';
import { Modals, type BuildKitInfoResponse } from './components/Modals';
import { useAudioEngine } from './hooks/useAudioEngine';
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
  formatFileSize,
  getExtension,
  getFormatLabel,
  getNextQueueIndex,
  parseM3uPlaylist,
  shouldLoopAB,
  SUBTITLE_EXTENSIONS,
} from './utils/playlist';
import {
  calculateSyncOffsetMs,
  findActiveCue,
  parseSubtitleText,
  serializeSrt,
  serializeVtt,
} from './utils/subtitles';
import type {
  ActiveModal,
  AppSettings,
  AudioEqState,
  CloudStream,
  DrawerTab,
  MediaItem,
  RepeatMode,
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

export default function App() {
  const displayProfile = useDisplayAdapt();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const m3uInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const toastTimerRef = useRef<number>(0);

  // Persisted state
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

  // Queue & active playback state
  const [queue, setQueue] = useState<MediaItem[]>(INITIAL_QUEUE);
  const [activeId, setActiveId] = useState<string | null>(INITIAL_QUEUE[0]?.id ?? null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(INITIAL_QUEUE[0]?.duration ?? 0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [shuffle, setShuffle] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);

  // Subtitles (empty until user loads SRT/VTT/ASS)
  const [subtitles, setSubtitles] = useState<SubtitleCue[]>([]);
  const [subtitleFileName, setSubtitleFileName] = useState('');
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0);

  // Video FX, Build Kit info & UI chrome
  const [videoFx, setVideoFx] = useState<VideoEffects>(DEFAULT_VIDEO_FX);
  const [buildKitInfo, setBuildKitInfo] = useState<BuildKitInfoResponse | null>(null);
  const [buildKitProgress, setBuildKitProgress] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('queue');
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const activeItem = useMemo(
    () => queue.find((item) => item.id === activeId) ?? null,
    [queue, activeId]
  );

  const activeCue = useMemo(
    () => findActiveCue(subtitles, currentTime, subtitleOffsetMs),
    [subtitles, currentTime, subtitleOffsetMs]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1900);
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

  // Persist user preferences when rememberPosition is enabled
  useEffect(() => {
    if (!settings.rememberPosition) return;
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.streams, JSON.stringify(streams));
    } catch {
      // Ignore storage quota errors
    }
  }, [streams]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.eq, JSON.stringify(eq));
    } catch {
      // Ignore storage quota errors
    }
  }, [eq]);

  // Auto-collapse drawer when window shrinks into compact mode
  useEffect(() => {
    if (displayProfile.autoOverlayDrawer && drawerOpen) {
      setDrawerOpen(false);
    }
    // Only run when crossing compact breakpoint
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayProfile.autoOverlayDrawer]);

  // Track Electron maximize state & native file-open events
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
          duration: 0,
          formatLabel: getFormatLabel(filePath),
          addedAt: Date.now(),
        };
      });
      setQueue((prev) => [...prev, ...items]);
      setActiveId(items[0].id);
      setIsPlaying(true);
      showToast(`Opened ${items.length} file${items.length > 1 ? 's' : ''}`);
    });
    return () => {
      unsubMax();
      unsubOpen();
    };
  }, [showToast]);

  // Fetch Build Kit ZIP status & size (when running against server)
  useEffect(() => {
    if (window.electronAPI?.isElectron) return;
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
  }, []);

  // Audio engine hook (10-band EQ, 200% boost, stereo pan)
  const { analyserRef, attachMediaElement, ensureContext } = useAudioEngine({
    mediaRef: videoRef,
    eq,
    volume,
    muted,
  });

  // Load real media (local file or cloud stream / HLS .m3u8) into HTML5 <video>
  useEffect(() => {
    const video = videoRef.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setMediaError(null);
    setIsBuffering(false);
    setLoopA(null);
    setLoopB(null);
    setCurrentTime(0);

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

    if (/^rtsp:\/\//i.test(activeItem.url) || /^rtmp:\/\//i.test(activeItem.url)) {
      setMediaError(
        'RTSP/RTMP streams require the native Windows Electron build with FFmpeg/libVLC helper. Use an HTTP/MP4 or HLS (.m3u8) URL in Web Preview.'
      );
      setIsPlaying(false);
      return;
    }

    setDuration(activeItem.duration || 0);
    setIsBuffering(true);
    attachMediaElement();

    const isHls =
      getExtension(activeItem.url) === 'm3u8' || /m3u8/i.test(activeItem.url);

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.loadSource(activeItem.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setIsBuffering(false);
        if (isPlaying) {
          video.play().catch(() => setIsPlaying(false));
        }
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setIsBuffering(false);
          setIsPlaying(false);
          setMediaError(
            'Stream failed to load. Check the URL, internet connection, or CORS permissions on the remote server.'
          );
        }
      });
    } else {
      video.src = activeItem.url;
      video.load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id, activeItem?.url]);

  // Sync play/pause & playbackRate with HTML5 <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeItem) return;
    video.playbackRate = playbackRate;
    if (isPlaying) {
      ensureContext();
      video.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      video.pause();
    }
  }, [isPlaying, playbackRate, activeItem, ensureContext]);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    const idx = queue.findIndex((i) => i.id === activeId);
    const nextIdx = getNextQueueIndex(idx, queue.length, repeat, shuffle);
    if (nextIdx >= 0) {
      setActiveId(queue[nextIdx].id);
      setCurrentTime(0);
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
    }
  }, [queue, activeId, repeat, shuffle]);

  const handlePrevious = useCallback(() => {
    if (queue.length === 0) return;
    if (currentTime > 4) {
      setCurrentTime(0);
      if (videoRef.current) {
        videoRef.current.currentTime = 0;
      }
      return;
    }
    const idx = queue.findIndex((i) => i.id === activeId);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    setActiveId(queue[prevIdx].id);
    setCurrentTime(0);
    setIsPlaying(true);
  }, [queue, activeId, currentTime]);

  // Wire native <video> element events
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onTimeUpdate = () => {
      if (!activeItem) return;
      const t = video.currentTime;
      if (shouldLoopAB(t, loopA, loopB) && loopA !== null) {
        video.currentTime = loopA;
        setCurrentTime(loopA);
        return;
      }
      setCurrentTime(t);
    };

    const onLoadedMeta = () => {
      if (!activeItem) return;
      setIsBuffering(false);
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
        setQueue((prev) =>
          prev.map((item) =>
            item.id === activeItem.id && item.duration === 0
              ? {
                  ...item,
                  duration: video.duration,
                  resolution:
                    video.videoWidth > 0
                      ? `${video.videoWidth}×${video.videoHeight}`
                      : item.resolution,
                }
              : item
          )
        );
      }
    };

    const onWaiting = () => setIsBuffering(true);
    const onPlaying = () => setIsBuffering(false);
    const onEnded = () => handleNext();
    const onError = () => {
      if (!activeItem) return;
      setIsBuffering(false);
      setIsPlaying(false);
      setMediaError(
        'This format or stream could not be decoded in the current environment. Try MP4/WebM/MP3 or load it in the native Windows Electron desktop build.'
      );
    };

    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onLoadedMeta);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);

    return () => {
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onLoadedMeta);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
    };
  }, [activeItem, loopA, loopB, handleNext]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Revoke object URLs on unmount
  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      hlsRef.current?.destroy();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (!activeItem) return;
    ensureContext();
    setIsPlaying((p) => !p);
  }, [activeItem, ensureContext]);

  const handleStop = useCallback(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    showToast('Stopped');
  }, [showToast]);

  const handleSeek = useCallback(
    (timeSeconds: number) => {
      const clamped = Math.max(0, Math.min(duration || 0, timeSeconds));
      setCurrentTime(clamped);
      if (videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
    },
    [duration]
  );

  const handleSetSpeed = useCallback(
    (rate: number) => {
      const clamped = Math.max(0.25, Math.min(4, Number(rate.toFixed(2))));
      setPlaybackRate(clamped);
      showToast(`Speed ${clamped}×`);
    },
    [showToast]
  );

  const handleShiftSubtitle = useCallback(
    (deltaMs: number) => {
      setSubtitleOffsetMs((prev) => {
        const next = prev + deltaMs;
        showToast(`Subtitle sync: ${next > 0 ? `+${next}` : next} ms`);
        return next;
      });
    },
    [showToast]
  );

  const handleToggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      rootRef.current?.requestFullscreen().catch(() => undefined);
    }
  }, []);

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
    if (buildKitProgress !== null) return;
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
  }, [buildKitProgress, showToast]);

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
            loadedSubtitle = true;
            showToast(`Loaded ${cues.length} subtitle cues`);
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

        const url = URL.createObjectURL(file);
        blobUrlsRef.current.push(url);
        addedMedia.push({
          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: deriveTitleFromSource(file.name),
          kind: detectMediaKind(file.name, file.type),
          sourceType: 'local',
          url,
          duration: 0,
          formatLabel: getFormatLabel(file.name, file.type),
          fileSize: formatFileSize(file.size),
          addedAt: Date.now(),
        });
      }

      if (addedMedia.length > 0) {
        setQueue((prev) => [...prev, ...addedMedia]);
        setActiveId(addedMedia[0].id);
        setIsPlaying(true);
        showToast(
          `Added ${addedMedia.length} item${addedMedia.length > 1 ? 's' : ''} to queue`
        );
      } else if (loadedSubtitle) {
        setDrawerOpen(true);
        setDrawerTab('subtitles');
      }
    },
    [showToast]
  );

  const handleOpenLocalFiles = useCallback(async () => {
    if (window.electronAPI) {
      const files = await window.electronAPI.openMediaDialog();
      if (files.length === 0) return;
      const items: MediaItem[] = files.map((f) => ({
        id: `win-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: deriveTitleFromSource(f.name),
        kind: detectMediaKind(f.name),
        sourceType: 'local',
        url: `file://${f.path.replace(/\\/g, '/')}`,
        duration: 0,
        formatLabel: getFormatLabel(f.name),
        fileSize: formatFileSize(f.size),
        addedAt: Date.now(),
      }));
      setQueue((prev) => [...prev, ...items]);
      setActiveId(items[0].id);
      setIsPlaying(true);
      showToast(`Opened ${items.length} file${items.length > 1 ? 's' : ''}`);
      return;
    }
    mediaInputRef.current?.click();
  }, [showToast]);

  const handleOpenSubtitleFile = useCallback(async () => {
    if (window.electronAPI) {
      const sub = await window.electronAPI.openSubtitleDialog();
      if (!sub) return;
      const cues = parseSubtitleText(sub.content, sub.name);
      if (cues.length > 0) {
        setSubtitles(cues);
        setSubtitleFileName(sub.name);
        setSubtitleOffsetMs(0);
        setDrawerOpen(true);
        setDrawerTab('subtitles');
        showToast(`Loaded ${cues.length} subtitle cues`);
      }
      return;
    }
    subtitleInputRef.current?.click();
  }, [showToast]);

  const handlePlayStream = useCallback(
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
      setActiveId(item.id);
      setIsPlaying(true);
      showToast(`Connecting to ${stream.name}`);
    },
    [showToast]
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
      setDrawerTab('cloud');
      setDrawerOpen(true);
    },
    [handlePlayStream]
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
      showToast(`Repeat: ${next === 'off' ? 'Off' : next === 'all' ? 'All' : 'One'}`);
      return next;
    });
  }, [showToast]);

  const handleCycleABLoop = useCallback(() => {
    if (loopA === null) {
      setLoopA(currentTime);
      showToast(`Loop A set at ${currentTime.toFixed(1)}s`);
    } else if (loopB === null) {
      if (currentTime <= loopA + 0.5) {
        setLoopA(null);
        showToast('Loop cleared');
      } else {
        setLoopB(currentTime);
        showToast(`Loop A–B active`);
      }
    } else {
      setLoopA(null);
      setLoopB(null);
      showToast('Loop A–B cleared');
    }
  }, [loopA, loopB, currentTime, showToast]);

  // Global VLC-familiar keyboard shortcuts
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
          setMuted((m) => {
            showToast(!m ? 'Muted' : 'Unmuted');
            return !m;
          });
          break;
        case 'f':
        case 'F':
          handleToggleFullscreen();
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleSeek(currentTime + settings.seekStepSeconds);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          handleSeek(currentTime - settings.seekStepSeconds);
          break;
        case 'ArrowUp':
          e.preventDefault();
          setVolume((v) => {
            const next = Math.min(2, Number((v + 0.05).toFixed(2)));
            showToast(`Volume ${Math.round(next * 100)}%`);
            return next;
          });
          setMuted(false);
          break;
        case 'ArrowDown':
          e.preventDefault();
          setVolume((v) => {
            const next = Math.max(0, Number((v - 0.05).toFixed(2)));
            showToast(`Volume ${Math.round(next * 100)}%`);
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
          handleSetSpeed(playbackRate - 0.25);
          break;
        case ']':
          handleSetSpeed(playbackRate + 0.25);
          break;
        case 'l':
        case 'L':
          handleCycleRepeat();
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
    currentTime,
    settings.seekStepSeconds,
    playbackRate,
    handleTogglePlay,
    handleStop,
    handleToggleFullscreen,
    handleSeek,
    handleShiftSubtitle,
    handleSetSpeed,
    handleCycleRepeat,
    handleNext,
    handleOpenLocalFiles,
    showToast,
  ]);

  // Native window control actions (Electron IPC with clean Web Preview behavior)
  const handleMinimize = () => {
    if (window.electronAPI) {
      void window.electronAPI.minimize();
    } else {
      showToast('Minimize works inside the native Windows desktop app');
    }
  };

  const handleToggleMaximize = () => {
    if (window.electronAPI) {
      void window.electronAPI.toggleMaximize().then(setIsMaximized);
    } else {
      handleToggleFullscreen();
    }
  };

  const handleClose = () => {
    if (window.electronAPI) {
      void window.electronAPI.close();
    } else {
      showToast('Close window works inside the native Windows desktop app');
    }
  };

  const canPiP =
    typeof document !== 'undefined' &&
    Boolean(document.pictureInPictureEnabled) &&
    Boolean(activeItem && activeItem.kind === 'video');

  return (
    <div
      ref={rootRef}
      data-playing={isPlaying ? 'true' : 'false'}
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
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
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

      {/* Custom Frameless Native Desktop Title Bar */}
      <TitleBar
        currentTitle={activeItem?.title ?? ''}
        isMaximized={isMaximized}
        buildKitSizeLabel={buildKitInfo?.ready ? buildKitInfo.sizeFormatted : ''}
        buildKitProgress={buildKitProgress}
        onMinimize={handleMinimize}
        onToggleMaximize={handleToggleMaximize}
        onClose={handleClose}
        onOpenLocalFiles={() => void handleOpenLocalFiles()}
        onOpenSubtitleFile={() => void handleOpenSubtitleFile()}
        onDownloadBuildKit={() => void handleDownloadBuildKit()}
        onOpenModal={setActiveModal}
        onOpenDrawerTab={(tab) => {
          setDrawerTab(tab);
          setDrawerOpen(true);
        }}
        onToggleDrawer={() => setDrawerOpen((d) => !d)}
        onTogglePlay={handleTogglePlay}
        onStop={handleStop}
        onNext={handleNext}
        onPrevious={handlePrevious}
        onToggleFullscreen={handleToggleFullscreen}
        onShiftSubtitle={handleShiftSubtitle}
        onResetSubtitle={() => {
          setSubtitleOffsetMs(0);
          showToast('Subtitle sync reset to 0 ms');
        }}
        onSetSpeed={handleSetSpeed}
        onSnapshot={handleSnapshot}
        onToggleMute={() => setMuted((m) => !m)}
      />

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
          buildKitInfo={buildKitInfo}
          buildKitProgress={buildKitProgress}
          onTogglePlay={handleTogglePlay}
          onOpenLocalFiles={() => void handleOpenLocalFiles()}
          onOpenStreamModal={() => setActiveModal('stream')}
          onToggleFullscreen={handleToggleFullscreen}
          onDownloadBuildKit={() => void handleDownloadBuildKit()}
        />

        <SidePanel
          open={drawerOpen}
          isOverlay={displayProfile.autoOverlayDrawer}
          widthPx={displayProfile.drawerWidth}
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
          queue={queue}
          activeId={activeId}
          onSelectMedia={(id) => {
            setActiveId(id);
            setIsPlaying(true);
          }}
          onRemoveMedia={(id) => {
            setQueue((prev) => {
              const next = prev.filter((item) => item.id !== id);
              if (activeId === id) {
                setActiveId(next[0]?.id ?? null);
                setIsPlaying(false);
              }
              return next;
            });
          }}
          onClearQueue={() => {
            setQueue([]);
            setActiveId(null);
            setIsPlaying(false);
          }}
          onOpenLocalFiles={() => void handleOpenLocalFiles()}
          subtitles={subtitles}
          subtitleFileName={subtitleFileName}
          subtitleOffsetMs={subtitleOffsetMs}
          subtitleStyle={settings.subtitleStyle}
          activeCueId={activeCue?.id ?? null}
          currentTime={currentTime}
          onLoadSubtitleFile={() => void handleOpenSubtitleFile()}
          onShiftSubtitle={handleShiftSubtitle}
          onSetSubtitleOffset={setSubtitleOffsetMs}
          onSyncCueToNow={(cueStartMs) => {
            const offset = calculateSyncOffsetMs(cueStartMs, currentTime * 1000);
            setSubtitleOffsetMs(offset);
            showToast(`Synced cue to playhead (${offset > 0 ? `+${offset}` : offset} ms)`);
          }}
          onUpdateSubtitleStyle={handleUpdateSubtitleStyle}
          onSeekToSeconds={handleSeek}
          onExportSubtitles={handleExportSubtitles}
          streams={streams}
          onPlayStream={handlePlayStream}
          onEnqueueStream={handleEnqueueStream}
          onDeleteStream={(id) => {
            setStreams((prev) => prev.filter((s) => s.id !== id));
            showToast('Removed saved stream');
          }}
          onOpenAddStreamModal={() => setActiveModal('stream')}
          eq={eq}
          onUpdateEq={(patch) => setEq((prev) => ({ ...prev, ...patch }))}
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

      {/* Bottom Transport Control Bar */}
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
        compact={displayProfile.compactTransport}
        canPiP={canPiP}
        onTogglePlay={handleTogglePlay}
        onStop={handleStop}
        onPrevious={handlePrevious}
        onNext={handleNext}
        onSeek={handleSeek}
        onVolumeChange={(v) => {
          setVolume(v);
          if (v > 0 && muted) setMuted(false);
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onSetSpeed={handleSetSpeed}
        onCycleRepeat={handleCycleRepeat}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleABLoop={handleCycleABLoop}
        onToggleSubtitles={() =>
          handleUpdateSubtitleStyle({ enabled: !settings.subtitleStyle.enabled })
        }
        onOpenVideoFx={() => setActiveModal('videoFx')}
        onTogglePiP={handleTogglePiP}
        onToggleFullscreen={handleToggleFullscreen}
        onToggleDrawer={() => setDrawerOpen((d) => !d)}
      />

      {/* Dialog Modals */}
      <Modals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        settings={settings}
        onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        onResetSettings={() => {
          setSettings(DEFAULT_SETTINGS);
          showToast('Preferences reset to defaults');
        }}
        displayProfile={displayProfile}
        videoFx={videoFx}
        onUpdateVideoFx={(patch) => setVideoFx((prev) => ({ ...prev, ...patch }))}
        onResetVideoFx={() => {
          setVideoFx(DEFAULT_VIDEO_FX);
          showToast('Video adjustments reset');
        }}
        onConnectStream={handleConnectStreamFromModal}
        onImportM3uFile={() => m3uInputRef.current?.click()}
        buildKitInfo={buildKitInfo}
        buildKitProgress={buildKitProgress}
        onDownloadBuildKit={() => void handleDownloadBuildKit()}
      />
    </div>
  );
}
