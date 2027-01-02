import { memo, useEffect, useRef } from 'react';
import { FolderOpen, Globe, AlertCircle, Upload, Download } from 'lucide-react';
import { APP_ICON_URL } from '../data/seed';
import { StageOsd } from './StageOsd';
import type {
  MediaItem,
  StageOsdState,
  SubtitleCue,
  SubtitleStyle,
  VideoEffects,
} from '../types/media';

interface BuildKitSummary {
  ready: boolean;
  filename: string;
  sizeFormatted: string;
  buildKitVersion: string;
}

interface PlayerStageProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  analyserRef: React.RefObject<AnalyserNode | null>;
  activeItem: MediaItem | null;
  isPlaying: boolean;
  isBuffering: boolean;
  mediaError: string | null;
  isDraggingFile: boolean;
  activeCue: SubtitleCue | null;
  subtitleStyle: SubtitleStyle;
  videoFx: VideoEffects;
  showVisualizer: boolean;
  lightweightMode: boolean;
  compactStage: boolean;
  isFullscreen: boolean;
  hideCursor: boolean;
  subtitleLiftPx: number;
  useCors: boolean;
  stageOsd: StageOsdState | null;
  showBuildKit: boolean;
  buildKitInfo: BuildKitSummary | null;
  buildKitProgress: number | null;
  onTogglePlay: () => void;
  onStageInteract: () => void;
  onWheelAdjustVolume: (deltaY: number) => void;
  onOpenLocalFiles: () => void;
  onOpenStreamModal: () => void;
  onToggleFullscreen: () => void;
  onDownloadBuildKit: () => void;
}

export const PlayerStage = memo(function PlayerStage({
  videoRef,
  analyserRef,
  activeItem,
  isPlaying,
  isBuffering,
  mediaError,
  isDraggingFile,
  activeCue,
  subtitleStyle,
  videoFx,
  showVisualizer,
  lightweightMode,
  compactStage,
  isFullscreen,
  hideCursor,
  subtitleLiftPx,
  useCors,
  stageOsd,
  showBuildKit,
  buildKitInfo,
  buildKitProgress,
  onTogglePlay,
  onStageInteract,
  onWheelAdjustVolume,
  onOpenLocalFiles,
  onOpenStreamModal,
  onToggleFullscreen,
  onDownloadBuildKit,
}: PlayerStageProps) {
  const visualizerRef = useRef<HTMLCanvasElement | null>(null);

  // Lightweight 30fps audio frequency visualizer (pauses automatically when paused or tab hidden)
  useEffect(() => {
    const canvas = visualizerRef.current;
    if (!canvas || activeItem?.kind !== 'audio' || !showVisualizer || lightweightMode) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastFrameAt = 0;
    const freqData = new Uint8Array(48);
    const barCount = 36;
    const gap = 5;
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#d98a42';

    const draw = (now = performance.now()) => {
      if (isPlaying && !document.hidden) {
        rafId = requestAnimationFrame(draw);
        if (lastFrameAt > 0 && now - lastFrameAt < 32) {
          return;
        }
        lastFrameAt = now;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const analyser = analyserRef.current;
      let hasLiveEnergy = false;
      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(freqData);
        for (let i = 0; i < 32; i++) {
          if (freqData[i] > 4) {
            hasLiveEnergy = true;
            break;
          }
        }
      }

      const barWidth = (w - gap * (barCount - 1)) / barCount;

      // Batch accent and neutral bars into two fill passes to minimize canvas state churn
      ctx.fillStyle = accent;
      ctx.beginPath();
      for (let i = 0; i < barCount; i += 3) {
        const ratio =
          isPlaying && hasLiveEnergy ? Math.max(0.08, (freqData[i] ?? 0) / 255) : 0.08;
        const barH = Math.max(4, Math.round(ratio * (h - 6)));
        ctx.roundRect(i * (barWidth + gap), h - barH, barWidth, barH, 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(225, 228, 234, 0.55)';
      ctx.beginPath();
      for (let i = 0; i < barCount; i++) {
        if (i % 3 === 0) continue;
        const ratio =
          isPlaying && hasLiveEnergy ? Math.max(0.08, (freqData[i] ?? 0) / 255) : 0.08;
        const barH = Math.max(4, Math.round(ratio * (h - 6)));
        ctx.roundRect(i * (barWidth + gap), h - barH, barWidth, barH, 2);
      }
      ctx.fill();
    };

    const onVisibilityChange = () => {
      cancelAnimationFrame(rafId);
      if (!document.hidden) {
        lastFrameAt = 0;
        draw();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    draw();
    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeItem?.kind, isPlaying, showVisualizer, lightweightMode, analyserRef]);

  const hasFilter =
    videoFx.brightness !== 1 ||
    videoFx.contrast !== 1 ||
    videoFx.saturation !== 1 ||
    videoFx.hue !== 0;
  const hasTransform = videoFx.mirrorX || videoFx.flipY;

  const filterCss = hasFilter
    ? `brightness(${videoFx.brightness}) contrast(${videoFx.contrast}) saturate(${videoFx.saturation}) hue-rotate(${videoFx.hue}deg)`
    : undefined;
  const transformCss = hasTransform
    ? `scaleX(${videoFx.mirrorX ? -1 : 1}) scaleY(${videoFx.flipY ? -1 : 1})`
    : undefined;

  const aspectClass =
    videoFx.aspectRatio === '16:9'
      ? 'aspect-video max-h-full max-w-full'
      : videoFx.aspectRatio === '4:3'
        ? 'aspect-[4/3] max-h-full max-w-full'
        : videoFx.aspectRatio === '21:9'
          ? 'aspect-[21/9] max-h-full max-w-full'
          : 'h-full w-full';

  const objectFitClass = videoFx.aspectRatio === 'fill' ? 'object-cover' : 'object-contain';

  const isVideo = activeItem?.kind === 'video';
  const isAudio = activeItem?.kind === 'audio';

  return (
    <div
      data-testid="player-stage"
      className={`relative flex flex-1 min-h-0 min-w-0 items-center justify-center overflow-hidden ${
        isFullscreen ? 'bg-black' : 'bg-[#121315]'
      } ${hideCursor ? 'cursor-none' : ''}`}
      onMouseDown={onStageInteract}
      onDoubleClick={onToggleFullscreen}
      onWheel={(e) => {
        if (!mediaError && !isDraggingFile) {
          onWheelAdjustVolume(e.deltaY);
        }
      }}
    >
      {/* Real HTML5 video element (also drives audio playback when kind === 'audio') */}
      <video
        key={useCors ? 'cors' : 'nocors'}
        ref={videoRef}
        playsInline
        preload="metadata"
        crossOrigin={useCors ? 'anonymous' : undefined}
        onClick={onTogglePlay}
        style={hasFilter || hasTransform ? { filter: filterCss, transform: transformCss } : undefined}
        className={
          isVideo
            ? `${aspectClass} ${objectFitClass} ${hideCursor ? 'cursor-none' : 'cursor-pointer'} ${
                isFullscreen ? 'bg-black' : 'bg-[#121315]'
              }`
            : 'sr-only'
        }
      />

      {/* Audio Mode Stage */}
      {isAudio && activeItem && (
        <div
          onClick={onTogglePlay}
          className={`flex h-full w-full max-w-2xl ${
            hideCursor ? 'cursor-none' : 'cursor-pointer'
          } flex-col items-center justify-center px-4 py-4 text-center`}
        >
          <div
            className={`relative overflow-hidden border border-[var(--border-subtle)] bg-[#202225] shadow-2xl shadow-black/50 ${
              compactStage
                ? 'mb-2 h-16 w-16 rounded-xl'
                : 'mb-6 h-48 w-48 sm:h-52 sm:w-52 rounded-2xl'
            }`}
          >
            <img
              src={activeItem.poster || APP_ICON_URL}
              alt={activeItem.title}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>

          <h2 className="text-[20px] font-semibold tracking-tight text-[#f1f2f4]">
            {activeItem.title}
          </h2>
          <p className="mt-1 text-[13px] text-[#9ea4b0]">
            {activeItem.artist || activeItem.subtitle || 'Audio Track'} · {activeItem.formatLabel}
            {activeItem.resolution ? ` · ${activeItem.resolution}` : ''}
          </p>

          {showVisualizer && !lightweightMode && (
            <canvas
              ref={visualizerRef}
              width={420}
              height={68}
              className="mt-7 w-full max-w-[420px] rounded"
              aria-label="Audio frequency visualizer"
            />
          )}
        </div>
      )}

      {/* Clean Empty Stage (no sample videos or audios bundled) */}
      {!activeItem && (
        <div className={`flex max-w-lg flex-col items-center justify-center px-4 text-center ${compactStage ? 'py-2' : 'px-6'}`}>
          <img
            src={APP_ICON_URL}
            alt="RJSP Media Player 3D icon"
            referrerPolicy="no-referrer"
            className={`${compactStage ? 'mb-1.5 h-9 w-9 rounded-lg' : 'mb-5 h-20 w-20 rounded-2xl'} object-cover shadow-2xl shadow-black/60 ring-1 ring-white/15`}
          />
          <h1 className={`${compactStage ? 'text-[13px]' : 'text-[22px]'} font-semibold tracking-tight text-[#f1f2f4]`}>
            Ready to play media
          </h1>
          {!compactStage && (
            <p className="mt-2 text-[13px] leading-relaxed text-[#9ea4b0]">
              Open any local video or audio file, drop SRT, VTT, or ASS subtitles onto the window,
              or connect directly to a cloud stream.
            </p>
          )}
          <div className={`${compactStage ? 'mt-2 gap-1.5' : 'mt-6 gap-2.5'} flex flex-wrap items-center justify-center`}>
            <button
              type="button"
              onClick={onOpenLocalFiles}
              className={`btn-press flex items-center gap-1.5 rounded-lg bg-[var(--accent)] ${
                compactStage ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-2 text-[13px]'
              } font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] whitespace-nowrap`}
            >
              <FolderOpen className={compactStage ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
              Open File
            </button>
            <button
              type="button"
              onClick={onOpenStreamModal}
              className={`btn-press flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[#26292e] ${
                compactStage ? 'px-2.5 py-1 text-[11px]' : 'px-4 py-2 text-[13px]'
              } font-medium text-[#f1f2f4] hover:bg-[#31353c] whitespace-nowrap`}
            >
              <Globe className={compactStage ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
              Open Stream
            </button>
            {showBuildKit && !compactStage && (
              <button
                type="button"
                onClick={onDownloadBuildKit}
                disabled={buildKitProgress !== null}
                className="btn-press flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[#1d2024] px-4 py-2 text-[13px] font-medium text-[#e1e4ea] hover:bg-[#2a2e34] disabled:opacity-75 whitespace-nowrap"
              >
                <Download className="h-4 w-4 text-[var(--accent)]" />
                {buildKitProgress !== null
                  ? `Downloading Build Kit... ${buildKitProgress}%`
                  : `Download Build Kit${buildKitInfo?.ready ? ` (${buildKitInfo.sizeFormatted})` : ''}`}
              </button>
            )}
          </div>
          {!compactStage && (
            <p className="mt-4 text-[11.5px] text-[#78808e]">
              {showBuildKit
                ? 'Includes Windows x64 Electron runtime, FFmpeg/FFprobe codecs, DLLs, NSIS, 3D icon, and source.'
                : 'Supports MKV, MP4, WebM, AVI, MOV, MP3, FLAC, HLS/RTSP streams, chapters, and SRT/VTT/ASS subtitles.'}
            </p>
          )}
        </div>
      )}

      {/* Real-time Subtitle Overlay */}
      {subtitleStyle.enabled && activeCue && activeItem && (
        <div
          data-testid="subtitle-overlay"
          style={{ bottom: `${Math.max(subtitleStyle.bottomOffset, subtitleLiftPx)}px` }}
          className="pointer-events-none absolute inset-x-4 z-20 flex justify-center transition-[bottom] duration-200"
        >
          <p
            style={{
              fontSize: `${subtitleStyle.fontSize}px`,
              color: subtitleStyle.color,
              backgroundColor: `rgba(12, 13, 15, ${subtitleStyle.bgOpacity})`,
            }}
            className="max-w-[82%] whitespace-pre-line rounded-md px-3.5 py-1.5 text-center font-medium leading-snug tracking-[0.005em] shadow-lg"
          >
            {activeCue.text}
          </p>
        </div>
      )}

      {/* On-Screen Display (Volume, Seek, Speed, Subtitle Sync, Tracks) */}
      <StageOsd
        osd={stageOsd}
        lightweightMode={lightweightMode}
        clearTopBar={subtitleLiftPx > 0}
      />

      {/* Buffering Indicator */}
      {isBuffering && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/30">
          <div className="rounded-lg border border-[var(--border-strong)] bg-[#202225]/95 px-4 py-2 text-[12px] font-medium text-[#e1e4ea]">
            Buffering stream...
          </div>
        </div>
      )}

      {/* Inline Media Error Recovery */}
      {mediaError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#141619]/90 p-6">
          <div className="flex max-w-md flex-col items-center rounded-xl border border-[var(--border-strong)] bg-[#222529] p-6 text-center shadow-2xl">
            <AlertCircle className="h-7 w-7 text-[#e07a5f]" />
            <h3 className="mt-3 text-[15px] font-semibold text-[#f1f2f4]">Unable to play source</h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#a8adb8]">{mediaError}</p>
            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenLocalFiles}
                className="btn-press rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
              >
                Open Local File
              </button>
              <button
                type="button"
                onClick={onOpenStreamModal}
                className="btn-press rounded-lg border border-[var(--border-strong)] bg-[#2c3036] px-3.5 py-1.5 text-[12px] font-medium text-[#e1e4ea] hover:bg-[#373c44]"
              >
                Change Stream
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drag & Drop Target Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--accent)] bg-[#1a1c20]/90 text-center">
          <Upload className="h-8 w-8 text-[var(--accent)]" />
          <p className="mt-2.5 text-[15px] font-semibold text-white">
            Drop media or subtitle file to open
          </p>
          <p className="mt-1 text-[12px] text-[#a8adb8]">
            Video, audio, M3U playlists, and SRT / VTT / ASS subtitles supported
          </p>
        </div>
      )}
    </div>
  );
});
