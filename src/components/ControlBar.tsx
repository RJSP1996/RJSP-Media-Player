import { memo, useEffect, useMemo, useRef, useState } from 'react';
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
  Layers,
  ListVideo,
  Check,
} from 'lucide-react';
import { findActiveChapter, formatDuration } from '../utils/playlist';
import type {
  ChapterMarker,
  MediaAudioTrack,
  MediaSubtitleTrack,
  RepeatMode,
} from '../types/media';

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
  onSeek: (timeSeconds: number, opts?: { scrubbing?: boolean }) => void;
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
  chapters: ChapterMarker[];
  audioTracks: MediaAudioTrack[];
  activeAudioTrackId: string | null;
  subtitleTracks: MediaSubtitleTrack[];
  activeSubtitleTrackId: string | null;
  onSelectAudioTrack: (trackId: string) => void;
  onCycleAudioTrack: () => void;
  onSelectSubtitleTrack: (trackId: string | null) => void;
  onLoadSubtitleFile: () => void;
  onWheelAdjustVolume: (deltaY: number) => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export const ControlBar = memo(function ControlBar({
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
  chapters,
  audioTracks,
  activeAudioTrackId,
  subtitleTracks,
  activeSubtitleTrackId,
  onSelectAudioTrack,
  onCycleAudioTrack,
  onSelectSubtitleTrack,
  onLoadSubtitleFile,
  onWheelAdjustVolume,
}: ControlBarProps) {
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [tracksMenuOpen, setTracksMenuOpen] = useState(false);
  const [chaptersMenuOpen, setChaptersMenuOpen] = useState(false);
  const [volumePopoverOpen, setVolumePopoverOpen] = useState(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const isScrubbingRef = useRef(false);
  const hasDraggedRef = useRef(false);
  const pointerDownXRef = useRef<number | null>(null);
  const latestScrubValRef = useRef<number | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const finishScrub = () => {
      if (!isScrubbingRef.current) return;
      const wasDragged = hasDraggedRef.current;
      isScrubbingRef.current = false;
      hasDraggedRef.current = false;
      pointerDownXRef.current = null;
      const finalTime = latestScrubValRef.current;
      latestScrubValRef.current = null;
      setScrubTime(null);
      if (wasDragged && finalTime !== null) {
        onSeek(finalTime, { scrubbing: false });
      }
    };
    window.addEventListener('pointerup', finishScrub, { passive: true });
    window.addEventListener('pointercancel', finishScrub, { passive: true });
    return () => {
      window.removeEventListener('pointerup', finishScrub);
      window.removeEventListener('pointercancel', finishScrub);
    };
  }, [onSeek]);

  const anyMenuOpen = speedMenuOpen || tracksMenuOpen || chaptersMenuOpen;
  useEffect(() => {
    if (!anyMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!footerRef.current?.contains(e.target as Node)) {
        setSpeedMenuOpen(false);
        setTracksMenuOpen(false);
        setChaptersMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSpeedMenuOpen(false);
        setTracksMenuOpen(false);
        setChaptersMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [anyMenuOpen]);

  const safeDuration = duration > 0 ? duration : 0;
  const displayTime = scrubTime !== null ? scrubTime : currentTime;
  const progressPercent = safeDuration > 0 ? Math.min(100, (displayTime / safeDuration) * 100) : 0;
  const loopAPct = loopA !== null && safeDuration > 0 ? (loopA / safeDuration) * 100 : null;
  const loopBPct = loopB !== null && safeDuration > 0 ? (loopB / safeDuration) * 100 : null;

  const hoverChapter =
    hoverTime !== null && chapters.length > 0 ? findActiveChapter(chapters, hoverTime) : null;
  const activeChapterId = useMemo(
    () => (chaptersMenuOpen && chapters.length > 0 ? findActiveChapter(chapters, displayTime)?.id : null),
    [chaptersMenuOpen, chapters, displayTime]
  );

  const chapterTicks = useMemo(() => {
    if (safeDuration <= 0 || isLive || chapters.length === 0) return null;
    return chapters.map((ch) => {
      const pct = (ch.startTime / safeDuration) * 100;
      if (pct <= 0.5 || pct >= 99.5) return null;
      return (
        <div
          key={ch.id}
          style={{ left: `${pct}%` }}
          className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-[#121315]/85"
        />
      );
    });
  }, [chapters, safeDuration, isLive]);

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.7 ? Volume1 : Volume2;

  const abLabel =
    loopA !== null && loopB !== null ? 'A–B' : loopA !== null ? 'A–?' : 'A–B';

  return (
    <footer
      ref={footerRef}
      className={`relative z-30 shrink-0 border-t border-[var(--border-subtle)] ${
        isFullscreen ? 'bg-[#1f2125]/92 backdrop-blur-md' : 'bg-[#1f2125]'
      } px-2.5 sm:px-4 pb-2 sm:pb-2.5 pt-1.5 sm:pt-2 select-none`}
    >
      {/* Timeline Scrubber Row */}
      <div className="mb-1.5 sm:mb-2 flex items-center gap-2 sm:gap-3">
        <span className="hidden min-[300px]:block w-[40px] sm:w-[46px] shrink-0 text-right font-mono text-[10.5px] sm:text-[11px] text-[#c7ccd6] tabular">
          {formatDuration(displayTime)}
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
            {/* Chapter Marker Ticks */}
            {chapterTicks}
          </div>

          <input
            type="range"
            min={0}
            max={safeDuration || 100}
            step={0.1}
            value={isLive ? 100 : Math.min(displayTime, safeDuration || 100)}
            disabled={safeDuration <= 0 || isLive}
            aria-label="Seek timeline"
            onPointerDown={(e) => {
              if (safeDuration <= 0 || isLive) return;
              isScrubbingRef.current = true;
              hasDraggedRef.current = false;
              pointerDownXRef.current = e.clientX;
              latestScrubValRef.current = null;
            }}
            onPointerMove={(e) => {
              if (
                !isScrubbingRef.current ||
                hasDraggedRef.current ||
                pointerDownXRef.current === null
              ) {
                return;
              }
              if (Math.abs(e.clientX - pointerDownXRef.current) > 3) {
                hasDraggedRef.current = true;
              }
            }}
            onChange={(e) => {
              const nextVal = Number(e.target.value);
              if (isScrubbingRef.current && hasDraggedRef.current) {
                latestScrubValRef.current = nextVal;
                setScrubTime(nextVal);
                onSeek(nextVal, { scrubbing: true });
              } else {
                latestScrubValRef.current = null;
                onSeek(nextVal, { scrubbing: false });
              }
            }}
            className="rjsp-slider relative z-10 w-full opacity-95"
          />

          {hoverTime !== null && !isLive && (
            <div
              style={{ left: `${hoverPercent}%` }}
              className="pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded bg-[#2c3036] px-2 py-0.5 font-mono text-[10px] text-[#f1f2f4] shadow-lg ring-1 ring-white/10 tabular"
            >
              {formatDuration(hoverTime)}
              {hoverChapter ? ` · ${hoverChapter.title}` : ''}
            </div>
          )}
        </div>

        <span className="hidden min-[300px]:block w-[40px] sm:w-[46px] shrink-0 font-mono text-[10.5px] sm:text-[11px] text-[#8d95a4] tabular">
          {isLive ? 'LIVE' : formatDuration(safeDuration)}
        </span>
      </div>

      {/* Main Transport Controls Row */}
      <div className="flex items-center justify-between gap-1 sm:gap-2">
        {/* Left: Core Playback Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1.5">
          <button
            type="button"
            onClick={onPrevious}
            aria-label="Previous track"
            className="btn-press hidden min-[280px]:flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
            className="btn-press flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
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
            className="btn-press hidden min-[380px]:flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="btn-press hidden min-[280px]:flex h-8 w-8 items-center justify-center rounded-md text-[#c7ccd6] hover:bg-white/[0.08] hover:text-white"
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
        <div className="flex items-center gap-0.5 sm:gap-1.5">
          {/* Speed Selector */}
          <div className="relative hidden min-[420px]:block">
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

          {/* Volume + 200% Boost Area (hover + mouse wheel adjusts volume) */}
          <div
            data-testid="volume-control-area"
            onWheel={(e) => onWheelAdjustVolume(e.deltaY)}
            onMouseEnter={() => setVolumePopoverOpen(true)}
            onMouseLeave={() => setVolumePopoverOpen(false)}
            title="Scroll wheel over volume area to adjust volume (0–200%)"
            className="relative flex items-center gap-1.5 pl-0.5 pr-0.5 sm:pl-1 sm:pr-1"
          >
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
              className="rjsp-slider hidden sm:block w-20 md:w-24"
            />
            <span
              className={`hidden sm:inline w-[36px] text-right font-mono text-[11px] tabular ${
                volume > 1 && !muted ? 'text-[var(--accent)]' : 'text-[#9ea4b0]'
              }`}
            >
              {Math.round((muted ? 0 : volume) * 100)}%
            </span>

            {/* Hover Volume Popover for narrow/compact windows (< 640px) */}
            {volumePopoverOpen && (
              <div className="sm:hidden absolute bottom-full left-1/2 z-50 mb-1.5 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[#24272c] px-2.5 py-1.5 shadow-2xl shadow-black/70">
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={muted ? 0 : volume}
                  aria-label="Compact volume slider"
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  className="rjsp-slider w-20"
                />
                <span
                  className={`w-[34px] text-right font-mono text-[10.5px] tabular ${
                    volume > 1 && !muted ? 'text-[var(--accent)]' : 'text-[#d5d9e2]'
                  }`}
                >
                  {Math.round((muted ? 0 : volume) * 100)}%
                </span>
              </div>
            )}
          </div>

          <div className="hidden sm:block mx-0.5 h-4 w-px bg-white/10" />

          {/* Multi-Track Audio & Subtitle Switcher */}
          <div className="relative hidden min-[340px]:block">
            <button
              type="button"
              onClick={() => {
                setTracksMenuOpen((v) => !v);
                setChaptersMenuOpen(false);
                setSpeedMenuOpen(false);
              }}
              aria-label="Audio and subtitle tracks"
              aria-expanded={tracksMenuOpen}
              title={
                audioTracks.length > 1
                  ? `Audio (${audioTracks.length} tracks) & subtitle streams · Press B to cycle audio`
                  : 'Audio & subtitle streams'
              }
              className={`btn-press relative flex h-8 w-8 items-center justify-center rounded-md ${
                tracksMenuOpen || audioTracks.length > 1 || subtitleTracks.length > 0
                  ? 'text-[#f1f2f4] hover:bg-white/[0.08] hover:text-white'
                  : 'text-[#a8adb8] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Layers className="h-4 w-4" />
              {audioTracks.length > 1 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                />
              )}
            </button>

            {tracksMenuOpen && (
              <div className="rjsp-scroll absolute bottom-[calc(100%+6px)] right-0 z-50 max-h-[70vh] w-72 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[#24272c] p-2 shadow-2xl shadow-black/70 text-left">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#838a98]">
                    Audio Streams{audioTracks.length > 0 ? ` (${audioTracks.length})` : ''}
                  </span>
                  {audioTracks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        onCycleAudioTrack();
                        setTracksMenuOpen(false);
                      }}
                      className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                    >
                      Cycle (B)
                    </button>
                  )}
                </div>
                {audioTracks.length === 0 ? (
                  <p className="px-2 py-1.5 text-[11.5px] text-[#78808e]">
                    Default audio output
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {audioTracks.map((tr) => {
                      const active = tr.id === activeAudioTrackId;
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => {
                            onSelectAudioTrack(tr.id);
                            setTracksMenuOpen(false);
                          }}
                          className={`btn-press flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-[11.5px] ${
                            active
                              ? 'bg-[var(--accent-muted)] text-[var(--accent)] font-medium'
                              : 'text-[#d5d9e2] hover:bg-white/[0.06]'
                          }`}
                        >
                          <span className="truncate text-left">{tr.label}</span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="my-1.5 border-t border-[var(--border-subtle)]" />

                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#838a98]">
                    Subtitle Streams
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTracksMenuOpen(false);
                      onLoadSubtitleFile();
                    }}
                    className="text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    + Load File
                  </button>
                </div>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSubtitleTrack(null);
                      setTracksMenuOpen(false);
                    }}
                    className={`btn-press flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-[11.5px] ${
                      !subtitlesEnabled || activeSubtitleTrackId === null
                        ? 'bg-[var(--accent-muted)] text-[var(--accent)] font-medium'
                        : 'text-[#d5d9e2] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span>Subtitles Off</span>
                    {(!subtitlesEnabled || activeSubtitleTrackId === null) && (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </button>
                  {subtitleTracks.map((sub) => {
                    const active = subtitlesEnabled && sub.id === activeSubtitleTrackId;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          onSelectSubtitleTrack(sub.id);
                          setTracksMenuOpen(false);
                        }}
                        className={`btn-press flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-[11.5px] ${
                          active
                            ? 'bg-[var(--accent-muted)] text-[var(--accent)] font-medium'
                            : 'text-[#d5d9e2] hover:bg-white/[0.06]'
                        }`}
                      >
                        <span className="truncate">{sub.label}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Chapters Menu (shown when media contains chapters) */}
          {chapters.length > 0 && !compact && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setChaptersMenuOpen((v) => !v);
                  setTracksMenuOpen(false);
                  setSpeedMenuOpen(false);
                }}
                aria-label="Chapters"
                aria-expanded={chaptersMenuOpen}
                title={`Chapters (${chapters.length})`}
                className="btn-press flex h-8 w-8 items-center justify-center rounded-md text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
              >
                <ListVideo className="h-4 w-4" />
              </button>

              {chaptersMenuOpen && (
                <div className="rjsp-scroll absolute bottom-[calc(100%+6px)] right-0 z-50 max-h-64 w-64 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[#24272c] p-1.5 shadow-2xl shadow-black/70 text-left">
                  <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#838a98]">
                    Chapters ({chapters.length})
                  </div>
                  {chapters.map((ch) => {
                    const activeCh = activeChapterId === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          onSeek(ch.startTime);
                          setChaptersMenuOpen(false);
                        }}
                        className={`btn-press flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-[11.5px] ${
                          activeCh
                            ? 'bg-[var(--accent-muted)] text-[var(--accent)] font-medium'
                            : 'text-[#d5d9e2] hover:bg-white/[0.06]'
                        }`}
                      >
                        <span className="truncate">{ch.title}</span>
                        <span className="shrink-0 font-mono text-[10.5px] text-[#8d95a4] tabular">
                          {formatDuration(ch.startTime)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
            className={`btn-press hidden min-[320px]:flex h-8 w-8 items-center justify-center rounded-md ${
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
            className={`btn-press hidden min-[260px]:flex h-8 w-8 items-center justify-center rounded-md ${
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
});
