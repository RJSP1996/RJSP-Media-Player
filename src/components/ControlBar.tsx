import { useState } from 'react';
import {
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Volume1,
  Maximize2,
  Minimize2,
  Repeat,
  Repeat1,
  Shuffle,
  Captions,
  PanelRight,
  SlidersHorizontal,
  PictureInPicture2,
} from 'lucide-react';
import { formatDuration } from '../utils/playlist';
import type { RepeatMode } from '../types/media';

interface ControlBarProps {
  isPlaying: boolean;
  isLive: boolean;
  currentTime: number;
  duration: number;
  volume: number; // 0 to 2
  muted: boolean;
  playbackRate: number;
  repeat: RepeatMode;
  shuffle: boolean;
  loopA: number | null;
  loopB: number | null;
  subtitlesEnabled: boolean;
  subtitleOffsetMs: number;
  isFullscreen: boolean;
  drawerOpen: boolean;
  compact: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (timeSeconds: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onSetSpeed: (rate: number) => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onCycleABLoop: () => void;
  onToggleSubtitles: () => void;
  onOpenVideoFx: () => void;
  onTogglePiP: () => void;
  onToggleFullscreen: () => void;
  onToggleDrawer: () => void;
  canPiP: boolean;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export function ControlBar({
  isPlaying,
  isLive,
  currentTime,
  duration,
  volume,
  muted,
  playbackRate,
  repeat,
  shuffle,
  loopA,
  loopB,
  subtitlesEnabled,
  subtitleOffsetMs,
  isFullscreen,
  drawerOpen,
  compact,
  onTogglePlay,
  onStop,
  onPrevious,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onSetSpeed,
  onCycleRepeat,
  onToggleShuffle,
  onCycleABLoop,
  onToggleSubtitles,
  onOpenVideoFx,
  onTogglePiP,
  onToggleFullscreen,
  onToggleDrawer,
  canPiP,
}: ControlBarProps) {
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);

  const safeDuration = duration > 0 ? duration : 0;
  const progressPercent = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const loopAPct = loopA !== null && safeDuration > 0 ? (loopA / safeDuration) * 100 : null;
  const loopBPct = loopB !== null && safeDuration > 0 ? (loopB / safeDuration) * 100 : null;

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.7 ? Volume1 : Volume2;

  const abLabel =
    loopA !== null && loopB !== null ? 'A–B' : loopA !== null ? 'A–?' : 'A–B';

  return (
    <footer className="relative z-30 shrink-0 border-t border-[var(--border-subtle)] bg-[#1f2125] px-3 sm:px-4 pb-2.5 pt-2 select-none">
      {/* Timeline Scrubber Row */}
      <div className="mb-2 flex items-center gap-3">
        <span className="w-[46px] shrink-0 text-right font-mono text-[11px] text-[#c7ccd6] tabular">
          {formatDuration(currentTime)}
        </span>

        <div
          className="relative flex flex-1 items-center py-1"
          onMouseMove={(e) => {
            if (safeDuration <= 0 || isLive) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setHoverPercent(ratio * 100);
            setHoverTime(ratio * safeDuration);
          }}
          onMouseLeave={() => setHoverTime(null)}
        >
          {/* Base Track */}
          <div className="pointer-events-none absolute inset-x-0 h-[4px] overflow-hidden rounded-full bg-white/12">
            {/* A-B Loop Highlight */}
            {loopAPct !== null && loopBPct !== null && loopBPct > loopAPct && (
              <div
                style={{ left: `${loopAPct}%`, width: `${loopBPct - loopAPct}%` }}
                className="absolute inset-y-0 bg-white/30"
              />
            )}
            {/* Progress Fill */}
            <div
              style={{ width: `${isLive ? 100 : progressPercent}%` }}
              className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]"
            />
          </div>

          <input
            type="range"
            min={0}
            max={safeDuration || 100}
            step={0.1}
            value={isLive ? 100 : Math.min(currentTime, safeDuration || 100)}
            disabled={safeDuration <= 0 || isLive}
            aria-label="Seek timeline"
            onChange={(e) => onSeek(Number(e.target.value))}
            className="rjsp-slider relative z-10 w-full opacity-95"
          />

          {hoverTime !== null && !isLive && (
            <div
              style={{ left: `${hoverPercent}%` }}
              className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-[#2c3036] px-1.5 py-0.5 font-mono text-[10px] text-[#f1f2f4] shadow-lg ring-1 ring-white/10 tabular"
            >
              {formatDuration(hoverTime)}
            </div>
          )}
        </div>

        <span className="w-[46px] shrink-0 font-mono text-[11px] text-[#8d95a4] tabular">
          {isLive ? 'LIVE' : formatDuration(safeDuration)}
        </span>
      </div>

      {/* Main Transport Controls Row */}
      <div className="flex items-center justify-between gap-2">
        {/* Left: Core Playback Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onPrevious}
            aria-label="Previous track"
            className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
            className="btn-press flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={onStop}
            aria-label="Stop playback"
            className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          {!compact && (
            <>
              <div className="mx-1 h-4 w-px bg-white/10" />
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                className={`btn-press flex h-8 w-8 items-center justify-center rounded-md ${
                  shuffle
                    ? 'bg-[var(--accent-muted)] text-[var(--accent)]'
                    : 'text-[#a8adb8] hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Repeat mode: ${repeat}`}
                className={`btn-press flex h-8 w-8 items-center justify-center rounded-md ${
                  repeat !== 'off'
                    ? 'bg-[var(--accent-muted)] text-[var(--accent)]'
                    : 'text-[#a8adb8] hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                {repeat === 'one' ? (
                  <Repeat1 className="h-3.5 w-3.5" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onCycleABLoop}
                aria-label="Toggle A-B loop"
                aria-pressed={loopA !== null}
                title="Click to set A, click again for B, click again to clear"
                className={`btn-press h-7 rounded-md px-2 font-mono text-[11px] font-medium whitespace-nowrap ${
                  loopA !== null
                    ? 'bg-[var(--accent-muted)] text-[var(--accent)]'
                    : 'text-[#a8adb8] hover:bg-white/[0.07] hover:text-white'
                }`}
              >
                {abLabel}
              </button>
            </>
          )}
        </div>

        {/* Right: Speed, Volume (0–200%), Subtitle, FX, Fullscreen, Side Panel */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          {/* Speed Selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSpeedMenuOpen((v) => !v)}
              aria-label="Playback speed"
              aria-expanded={speedMenuOpen}
              className="btn-press h-8 rounded-md px-2 font-mono text-[11.5px] font-medium text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white tabular whitespace-nowrap"
            >
              {playbackRate}×
            </button>
            {speedMenuOpen && (
              <div className="absolute bottom-[calc(100%+6px)] right-0 z-50 min-w-[84px] rounded-lg border border-[var(--border-strong)] bg-[#25282d] py-1 shadow-2xl shadow-black/60">
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => {
                      onSetSpeed(rate);
                      setSpeedMenuOpen(false);
                    }}
                    className={`btn-press flex w-full items-center justify-between px-3 py-1 font-mono text-[11.5px] tabular ${
                      playbackRate === rate
                        ? 'bg-[var(--accent-muted)] text-[var(--accent)]'
                        : 'text-[#d5d9e2] hover:bg-white/[0.07]'
                    }`}
                  >
                    <span>{rate}×</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Volume + 200% Boost Slider */}
          <div className="hidden sm:flex items-center gap-1.5 pl-1 pr-1">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
            >
              <VolumeIcon className="h-4 w-4" />
            </button>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume level up to 200 percent"
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="rjsp-slider w-20 md:w-24"
            />
            <span
              className={`w-[36px] text-right font-mono text-[11px] tabular ${
                volume > 1 && !muted ? 'text-[var(--accent)]' : 'text-[#9ea4b0]'
              }`}
            >
              {Math.round((muted ? 0 : volume) * 100)}%
            </span>
          </div>

          <div className="hidden sm:block mx-0.5 h-4 w-px bg-white/10" />

          <button
            type="button"
            onClick={onToggleSubtitles}
            aria-label="Toggle subtitles"
            aria-pressed={subtitlesEnabled}
            title={
              subtitleOffsetMs !== 0
                ? `Subtitles (offset ${subtitleOffsetMs > 0 ? '+' : ''}${subtitleOffsetMs}ms)`
                : 'Toggle subtitles'
            }
            className={`btn-press flex h-8 w-8 items-center justify-center rounded-md ${
              subtitlesEnabled
                ? 'bg-[var(--accent-muted)] text-[var(--accent)]'
                : 'text-[#a8adb8] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Captions className="h-4 w-4" />
          </button>

          {!compact && (
            <button
              type="button"
              onClick={onOpenVideoFx}
              aria-label="Video adjustments"
              title="Video adjustments & aspect ratio"
              className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}

          {canPiP && !compact && (
            <button
              type="button"
              onClick={onTogglePiP}
              aria-label="Picture in picture"
              className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleDrawer}
            aria-label="Toggle side panel"
            aria-pressed={drawerOpen}
            className={`btn-press flex h-8 w-8 items-center justify-center rounded-md ${
              drawerOpen
                ? 'bg-[var(--accent-muted)] text-[var(--accent)]'
                : 'text-[#a8adb8] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </footer>
  );
}
