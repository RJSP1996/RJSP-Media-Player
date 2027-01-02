import { memo, useMemo, useState } from 'react';
import {
  FolderOpen,
  Trash2,
  Plus,
  Search,
  Download,
  RotateCcw,
  Play,
  Globe,
  Film,
  Music,
  X,
  Crosshair,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Check,
} from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../data/seed';
import { formatDuration } from '../utils/playlist';
import { getResumeTimeForItem } from '../utils/persistence';
import { formatCueShortTime, shiftSubtitleCue } from '../utils/subtitles';
import type {
  AudioEqState,
  CloudStream,
  DrawerTab,
  MediaAudioTrack,
  MediaItem,
  ResumeEntry,
  SubtitleCue,
  SubtitleStyle,
} from '../types/media';

interface SidePanelProps {
  open: boolean;
  isOverlay: boolean;
  widthPx: number;
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  onPointerInsideChange?: (inside: boolean) => void;

  // Queue
  queue: MediaItem[];
  activeId: string | null;
  resumeMap: Record<string, ResumeEntry>;
  onSelectMedia: (id: string) => void;
  onRemoveMedia: (id: string) => void;
  onReorderQueue: (fromIndex: number, toIndex: number) => void;
  onClearQueue: () => void;
  onOpenLocalFiles: () => void;

  // Subtitles
  subtitles: SubtitleCue[];
  subtitleFileName: string;
  subtitleOffsetMs: number;
  subtitleStyle: SubtitleStyle;
  activeCueId: string | null;
  currentTime: number;
  onLoadSubtitleFile: () => void;
  onShiftSubtitle: (deltaMs: number) => void;
  onSetSubtitleOffset: (offsetMs: number) => void;
  onSyncCueToNow: (cueStartMs: number) => void;
  onUpdateSubtitleStyle: (patch: Partial<SubtitleStyle>) => void;
  onSeekToSeconds: (seconds: number) => void;
  onExportSubtitles: (format: 'srt' | 'vtt') => void;

  // Cloud streams
  streams: CloudStream[];
  onPlayStream: (stream: CloudStream) => void;
  onEnqueueStream: (stream: CloudStream) => void;
  onDeleteStream: (id: string) => void;
  onOpenAddStreamModal: () => void;

  // Audio Tracks & Equalizer
  audioTracks: MediaAudioTrack[];
  activeAudioTrackId: string | null;
  onSelectAudioTrack: (trackId: string) => void;
  onCycleAudioTrack: () => void;
  eq: AudioEqState;
  onUpdateEq: (patch: Partial<AudioEqState>) => void;
  onApplyEqPreset: (presetId: string) => void;
}

const TABS: Array<{ id: DrawerTab; label: string }> = [
  { id: 'queue', label: 'Queue' },
  { id: 'subtitles', label: 'Subtitles' },
  { id: 'cloud', label: 'Cloud' },
  { id: 'audio', label: 'Audio' },
];

export const SidePanel = memo(function SidePanel({
  open,
  isOverlay,
  widthPx,
  activeTab,
  onTabChange,
  onClose,
  onPointerInsideChange,
  queue,
  activeId,
  resumeMap,
  onSelectMedia,
  onRemoveMedia,
  onReorderQueue,
  onClearQueue,
  onOpenLocalFiles,
  subtitles,
  subtitleFileName,
  subtitleOffsetMs,
  subtitleStyle,
  activeCueId,
  currentTime,
  onLoadSubtitleFile,
  onShiftSubtitle,
  onSetSubtitleOffset,
  onSyncCueToNow,
  onUpdateSubtitleStyle,
  onSeekToSeconds,
  onExportSubtitles,
  streams,
  onPlayStream,
  onEnqueueStream,
  onDeleteStream,
  onOpenAddStreamModal,
  audioTracks,
  activeAudioTrackId,
  onSelectAudioTrack,
  onCycleAudioTrack,
  eq,
  onUpdateEq,
  onApplyEqPreset,
}: SidePanelProps) {
  const [queueQuery, setQueueQuery] = useState('');
  const [cueQuery, setCueQuery] = useState('');
  const [streamQuery, setStreamQuery] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [showAllCues, setShowAllCues] = useState(false);

  const isQueueTab = open && activeTab === 'queue';
  const isSubtitlesTab = open && activeTab === 'subtitles';
  const isCloudTab = open && activeTab === 'cloud';

  const filteredQueue = useMemo(() => {
    if (!isQueueTab) return [];
    const q = queueQuery.trim().toLowerCase();
    if (!q) return queue;
    return queue.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.formatLabel.toLowerCase().includes(q) ||
        (item.artist ?? '').toLowerCase().includes(q)
    );
  }, [isQueueTab, queue, queueQuery]);

  const queueIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!isQueueTab) return map;
    queue.forEach((item, idx) => map.set(item.id, idx));
    return map;
  }, [isQueueTab, queue]);

  const filteredCues = useMemo(() => {
    if (!isSubtitlesTab) return [];
    const q = cueQuery.trim().toLowerCase();
    if (!q) return subtitles;
    return subtitles.filter((cue) => cue.text.toLowerCase().includes(q));
  }, [isSubtitlesTab, subtitles, cueQuery]);

  const visibleCueSlice = useMemo(() => {
    if (!isSubtitlesTab) return [];
    const MAX_WINDOW = 160;
    if (showAllCues || filteredCues.length <= MAX_WINDOW) {
      return filteredCues;
    }
    const activeIdx = activeCueId
      ? filteredCues.findIndex((c) => c.id === activeCueId)
      : -1;
    const center = activeIdx >= 0 ? activeIdx : 0;
    const start = Math.max(0, Math.min(filteredCues.length - MAX_WINDOW, center - 40));
    return filteredCues.slice(start, start + MAX_WINDOW);
  }, [isSubtitlesTab, filteredCues, activeCueId, showAllCues]);

  const shiftedFilteredCues = useMemo(() => {
    if (!isSubtitlesTab) return [];
    return visibleCueSlice.map((cue) => ({
      cue,
      shifted: shiftSubtitleCue(cue, subtitleOffsetMs),
    }));
  }, [isSubtitlesTab, visibleCueSlice, subtitleOffsetMs]);

  const filteredStreams = useMemo(() => {
    if (!isCloudTab) return [];
    const q = streamQuery.trim().toLowerCase();
    if (!q) return streams;
    return streams.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.protocol.toLowerCase().includes(q)
    );
  }, [isCloudTab, streams, streamQuery]);

  if (!open) return null;

  return (
    <aside
      aria-label="Media workspace panel"
      onMouseEnter={() => onPointerInsideChange?.(true)}
      onMouseLeave={() => onPointerInsideChange?.(false)}
      style={{ width: isOverlay ? 'min(360px, 100vw)' : `${widthPx}px` }}
      className={`${
        isOverlay
          ? 'absolute inset-y-0 right-0 z-40 shadow-2xl shadow-black/70'
          : 'relative shrink-0'
      } flex min-h-0 flex-col border-l border-[var(--border-subtle)] bg-[#202226]`}
    >
      {/* Segmented Tab Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-2.5">
        <div
          role="tablist"
          aria-label="Panel sections"
          className="flex flex-1 items-center gap-0.5 rounded-lg bg-[#181a1d] p-0.5"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(tab.id)}
                className={`btn-press flex-1 rounded-md px-1.5 py-1 text-[11.5px] font-medium whitespace-nowrap ${
                  active
                    ? 'bg-[#2e3137] text-[#f1f2f4] shadow-sm'
                    : 'text-[#8d95a4] hover:text-[#d5d9e2]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {isOverlay && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close side panel"
            className="btn-press flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Tab Content Area */}
      <div className="rjsp-scroll flex-1 min-h-0 overflow-y-auto">
        {/* QUEUE TAB */}
        {activeTab === 'queue' && (
          <div className="flex flex-col">
            <div className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[#202226] p-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7f8694]" />
                  <input
                    type="text"
                    value={queueQuery}
                    onChange={(e) => setQueueQuery(e.target.value)}
                    placeholder="Filter queue..."
                    aria-label="Filter queue"
                    className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[#181a1d] pl-8 pr-2.5 text-[12px] text-[#f1f2f4] placeholder:text-[#6f7684] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={onOpenLocalFiles}
                  aria-label="Add local media files"
                  className="btn-press flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 text-[11.5px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[#838a98]">
                <span className="tabular">{queue.length} items</span>
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearQueue}
                    className="btn-press text-[#9ea4b0] hover:text-[#e07a5f]"
                  >
                    Clear queue
                  </button>
                )}
              </div>
            </div>

            {filteredQueue.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-[13px] font-medium text-[#d5d9e2]">
                  {queue.length === 0 ? 'Your queue is empty' : 'No matching items'}
                </p>
                <p className="mt-1 text-[12px] text-[#838a98]">
                  Drop files onto the window or click Add to load video or audio.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {filteredQueue.map((item) => {
                  const isActive = item.id === activeId;
                  const trueIdx = queueIndexMap.get(item.id) ?? -1;
                  const canReorder = !queueQuery.trim();
                  const resumeSec = getResumeTimeForItem(resumeMap, item);
                  const resumePct =
                    resumeSec > 0 && item.duration > 0
                      ? Math.min(100, Math.round((resumeSec / item.duration) * 100))
                      : 0;
                  const isDropTarget = dragOverIndex === trueIdx && dragIndex !== trueIdx;

                  return (
                    <li
                      key={item.id}
                      draggable={canReorder}
                      onDragStart={() => {
                        if (!canReorder) return;
                        setDragIndex(trueIdx);
                      }}
                      onDragOver={(e) => {
                        if (!canReorder || dragIndex === null) return;
                        e.preventDefault();
                        setDragOverIndex(trueIdx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (canReorder && dragIndex !== null && dragIndex !== trueIdx) {
                          onReorderQueue(dragIndex, trueIdx);
                        }
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`group relative flex items-center gap-1.5 px-2.5 py-2.5 transition-colors ${
                        isActive ? 'bg-[var(--accent-muted)]' : 'hover:bg-white/[0.04]'
                      } ${isDropTarget ? 'border-t-2 border-t-[var(--accent)]' : ''}`}
                    >
                      {canReorder && (
                        <span
                          title="Drag to reorder"
                          className="cursor-grab text-[#676e7c] opacity-55 group-hover:opacity-100"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectMedia(item.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#2a2d33] text-[#a8adb8]">
                          {item.kind === 'audio' ? (
                            <Music className="h-3.5 w-3.5" />
                          ) : (
                            <Film className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`truncate text-[12.5px] font-medium ${
                              isActive ? 'text-[var(--accent)]' : 'text-[#e8ebf0]'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8b92a0]">
                            <span>{item.formatLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular">
                              {item.isLive
                                ? 'LIVE'
                                : item.duration > 0
                                  ? formatDuration(item.duration)
                                  : '--:--'}
                            </span>
                            {resumeSec > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[10px] text-[var(--accent)] tabular">
                                  {formatDuration(resumeSec)}
                                </span>
                              </>
                            )}
                          </div>
                          {resumePct > 0 && (
                            <div className="mt-1 h-[2px] w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                style={{ width: `${resumePct}%` }}
                                className="h-full bg-[var(--accent)]"
                              />
                            </div>
                          )}
                        </div>
                      </button>

                      {canReorder && queue.length > 1 && (
                        <div className="hidden group-hover:flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={trueIdx <= 0}
                            onClick={() => onReorderQueue(trueIdx, trueIdx - 1)}
                            aria-label={`Move ${item.title} up`}
                            className="btn-press flex h-6 w-6 items-center justify-center rounded text-[#8d95a4] hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={trueIdx >= queue.length - 1}
                            onClick={() => onReorderQueue(trueIdx, trueIdx + 1)}
                            aria-label={`Move ${item.title} down`}
                            className="btn-press flex h-6 w-6 items-center justify-center rounded text-[#8d95a4] hover:bg-white/[0.08] hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => onRemoveMedia(item.id)}
                        aria-label={`Remove ${item.title}`}
                        className="btn-press flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#7f8694] opacity-70 hover:bg-white/[0.08] hover:text-[#e07a5f] hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* SUBTITLES SYNC TAB */}
        {activeTab === 'subtitles' && (
          <div className="flex flex-col">
            <div className="border-b border-[var(--border-subtle)] p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[12.5px] font-semibold text-[#f1f2f4]">Subtitle Sync</h3>
                  <p className="truncate text-[11px] text-[#8d95a4]">
                    {subtitleFileName || 'No external track loaded'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLoadSubtitleFile}
                  className="btn-press flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[#2a2d33] px-2.5 text-[11.5px] font-medium text-[#e8ebf0] hover:bg-[#343840] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Load File
                </button>
              </div>

              {/* Millisecond Delay Control */}
              <div className="rounded-lg bg-[#181a1d] p-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="subtitle-offset-input"
                    className="text-[11px] font-medium text-[#a8adb8]"
                  >
                    Timing Offset (ms)
                  </label>
                  <button
                    type="button"
                    onClick={() => onSetSubtitleOffset(0)}
                    disabled={subtitleOffsetMs === 0}
                    className="btn-press flex items-center gap-1 text-[11px] text-[#9ea4b0] hover:text-white disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>

                <div className="mt-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onShiftSubtitle(-500)}
                    className="btn-press h-7 shrink-0 rounded bg-[#272a30] px-1.5 font-mono text-[10.5px] text-[#d5d9e2] hover:bg-[#32363e] tabular"
                  >
                    -500
                  </button>
                  <button
                    type="button"
                    onClick={() => onShiftSubtitle(-50)}
                    className="btn-press h-7 shrink-0 rounded bg-[#272a30] px-1.5 font-mono text-[10.5px] text-[#d5d9e2] hover:bg-[#32363e] tabular"
                  >
                    -50
                  </button>
                  <input
                    id="subtitle-offset-input"
                    type="number"
                    step={50}
                    value={subtitleOffsetMs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) onSetSubtitleOffset(Math.round(v));
                    }}
                    className="h-7 min-w-[60px] flex-1 rounded border border-[var(--border-subtle)] bg-[#202226] px-1.5 text-center font-mono text-[12px] font-medium text-[var(--accent)] tabular focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => onShiftSubtitle(50)}
                    className="btn-press h-7 shrink-0 rounded bg-[#272a30] px-1.5 font-mono text-[10.5px] text-[#d5d9e2] hover:bg-[#32363e] tabular"
                  >
                    +50
                  </button>
                  <button
                    type="button"
                    onClick={() => onShiftSubtitle(500)}
                    className="btn-press h-7 shrink-0 rounded bg-[#272a30] px-1.5 font-mono text-[10.5px] text-[#d5d9e2] hover:bg-[#32363e] tabular"
                  >
                    +500
                  </button>
                </div>
                <p className="mt-1.5 text-[10.5px] text-[#7f8694]">
                  Negative shows earlier · Positive delays later (Keys: G / H)
                </p>
              </div>

              {/* Quick Style & Export Row */}
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <label className="flex flex-col gap-1 text-[#a8adb8]">
                  <span>Size ({subtitleStyle.fontSize}px)</span>
                  <input
                    type="range"
                    min={14}
                    max={40}
                    step={1}
                    value={subtitleStyle.fontSize}
                    onChange={(e) => onUpdateSubtitleStyle({ fontSize: Number(e.target.value) })}
                    className="rjsp-slider"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[#a8adb8]">
                  <span>Backdrop ({Math.round(subtitleStyle.bgOpacity * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={0.95}
                    step={0.05}
                    value={subtitleStyle.bgOpacity}
                    onChange={(e) => onUpdateSubtitleStyle({ bgOpacity: Number(e.target.value) })}
                    className="rjsp-slider"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onExportSubtitles('srt')}
                  disabled={subtitles.length === 0}
                  className="btn-press flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#282b31] text-[11px] font-medium text-[#e1e4ea] hover:bg-[#333740]"
                >
                  <Download className="h-3 w-3" />
                  Export SRT
                </button>
                <button
                  type="button"
                  onClick={() => onExportSubtitles('vtt')}
                  disabled={subtitles.length === 0}
                  className="btn-press flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[#282b31] text-[11px] font-medium text-[#e1e4ea] hover:bg-[#333740]"
                >
                  <Download className="h-3 w-3" />
                  Export VTT
                </button>
              </div>

              {/* Cue Search */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7f8694]" />
                <input
                  type="text"
                  value={cueQuery}
                  onChange={(e) => setCueQuery(e.target.value)}
                  placeholder="Search subtitle lines..."
                  aria-label="Search subtitle lines"
                  className="h-7 w-full rounded-md border border-[var(--border-subtle)] bg-[#181a1d] pl-8 pr-2.5 text-[11.5px] text-[#f1f2f4] placeholder:text-[#6f7684] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            {filteredCues.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12px] text-[#8d95a4]">
                {subtitles.length === 0
                  ? 'Load an SRT, WebVTT, or ASS subtitle file to inspect and resync cues.'
                  : 'No subtitle lines match your filter.'}
              </div>
            ) : (
              <>
                {filteredCues.length > visibleCueSlice.length && (
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[#1b1d21] px-3 py-1.5 text-[11px] text-[#8d95a4]">
                    <span>
                      Showing {visibleCueSlice.length} of {filteredCues.length} cues around playhead
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllCues(true)}
                      className="font-medium text-[var(--accent)] hover:underline"
                    >
                      Show all
                    </button>
                  </div>
                )}
                {showAllCues && filteredCues.length > 160 && (
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[#1b1d21] px-3 py-1.5 text-[11px] text-[#8d95a4]">
                    <span>Showing all {filteredCues.length} cues</span>
                    <button
                      type="button"
                      onClick={() => setShowAllCues(false)}
                      className="font-medium text-[var(--accent)] hover:underline"
                    >
                      Focus near playhead
                    </button>
                  </div>
                )}
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {shiftedFilteredCues.map(({ cue, shifted }) => {
                    const isActive = cue.id === activeCueId;
                    return (
                      <li
                        key={cue.id}
                        className={`flex items-start gap-2 px-3 py-2 transition-colors ${
                          isActive ? 'bg-[var(--accent-muted)]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSeekToSeconds(shifted.startMs / 1000)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2 font-mono text-[10.5px] text-[#8d95a4] tabular">
                            <span className={isActive ? 'text-[var(--accent)]' : ''}>
                              {formatCueShortTime(shifted.startMs)}
                            </span>
                            <span aria-hidden="true">→</span>
                            <span>{formatCueShortTime(shifted.endMs)}</span>
                          </div>
                          <p
                            className={`mt-0.5 text-[12px] leading-snug ${
                              isActive ? 'font-medium text-white' : 'text-[#d5d9e2]'
                            }`}
                          >
                            {cue.text}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSyncCueToNow(cue.startMs)}
                          title={`Align this cue to current playhead (${formatDuration(currentTime)})`}
                          aria-label={`Sync cue ${cue.index} to current time`}
                          className="btn-press mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#8d95a4] hover:bg-white/[0.09] hover:text-[var(--accent)]"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}

        {/* CLOUD STREAMING TAB */}
        {activeTab === 'cloud' && (
          <div className="flex flex-col">
            <div className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[#202226] p-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7f8694]" />
                  <input
                    type="text"
                    value={streamQuery}
                    onChange={(e) => setStreamQuery(e.target.value)}
                    placeholder="Filter streams..."
                    aria-label="Filter cloud streams"
                    className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[#181a1d] pl-8 pr-2.5 text-[12px] text-[#f1f2f4] placeholder:text-[#6f7684] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={onOpenAddStreamModal}
                  className="btn-press flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 text-[11.5px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Stream
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#838a98]">
                Direct HTTP, adaptive HLS (.m3u8), and M3U playlists.
              </p>
            </div>

            {filteredStreams.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Globe className="mx-auto h-6 w-6 text-[#6f7684]" />
                <p className="mt-2 text-[13px] font-medium text-[#d5d9e2]">No saved streams</p>
                <p className="mt-1 text-[12px] text-[#838a98]">
                  Add a cloud MP4, WebM, MP3, or HLS (.m3u8) URL to stream anytime.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {filteredStreams.map((stream) => (
                  <li key={stream.id} className="px-3 py-2.5 hover:bg-white/[0.04]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12.5px] font-medium text-[#eef0f4]">
                          {stream.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8b92a0]">
                          <span>{stream.protocol}</span>
                          <span aria-hidden="true">·</span>
                          <span>{stream.category}</span>
                        </div>
                        <div className="mt-1 truncate font-mono text-[10.5px] text-[#6d7482]">
                          {stream.url}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteStream(stream.id)}
                        aria-label={`Delete stream ${stream.name}`}
                        className="btn-press flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#7f8694] hover:bg-white/[0.08] hover:text-[#e07a5f]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPlayStream(stream)}
                        className="btn-press flex h-7 items-center gap-1 rounded bg-[#2c3036] px-2.5 text-[11px] font-medium text-[#f1f2f4] hover:bg-[var(--accent)] hover:text-[var(--accent-text)]"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Play Now
                      </button>
                      <button
                        type="button"
                        onClick={() => onEnqueueStream(stream)}
                        className="btn-press flex h-7 items-center gap-1 rounded border border-[var(--border-subtle)] bg-transparent px-2.5 text-[11px] text-[#b4bac6] hover:bg-white/[0.06] hover:text-white"
                      >
                        Add to Queue
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* AUDIO TRACKS & 10-BAND EQUALIZER TAB */}
        {activeTab === 'audio' && (
          <div className="space-y-4 p-3.5">
            {/* Multi-Audio Track Switcher (VLC-style) */}
            <div className="rounded-lg bg-[#181a1d] p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[12.5px] font-semibold text-[#f1f2f4]">Audio Track</h3>
                  <p className="text-[11px] text-[#8d95a4]">
                    {audioTracks.length > 1
                      ? `${audioTracks.length} audio streams available`
                      : audioTracks.length === 1
                        ? 'Single audio stream detected'
                        : 'Default audio output'}
                  </p>
                </div>
                {audioTracks.length > 1 && (
                  <button
                    type="button"
                    onClick={onCycleAudioTrack}
                    className="btn-press rounded-md border border-[var(--border-strong)] bg-[#2a2d33] px-2.5 py-1 text-[11px] font-medium text-[#e8ebf0] hover:bg-[#343840] whitespace-nowrap shrink-0"
                  >
                    Cycle (B)
                  </button>
                )}
              </div>

              {audioTracks.length > 0 ? (
                <div className="mt-2.5 space-y-1">
                  {audioTracks.map((tr) => {
                    const active = tr.id === activeAudioTrackId;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => onSelectAudioTrack(tr.id)}
                        className={`btn-press flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] ${
                          active
                            ? 'bg-[var(--accent-muted)] text-[var(--accent)] font-medium'
                            : 'text-[#d5d9e2] hover:bg-white/[0.06]'
                        }`}
                      >
                        <span className="truncate">{tr.label}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-[11px] leading-relaxed text-[#78808e]">
                  Multi-audio switching activates automatically for HLS streams, browser-exposed
                  tracks, or MKV/MP4 files in the Windows Electron app.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[13px] font-semibold text-[#f1f2f4]">10-Band Equalizer</h3>
                <p className="text-[11px] text-[#8d95a4]">Real-time Web Audio DSP chain</p>
              </div>
              <button
                type="button"
                onClick={() => onUpdateEq({ enabled: !eq.enabled })}
                aria-pressed={eq.enabled}
                className={`btn-press h-7 rounded-md px-3 text-[11.5px] font-semibold ${
                  eq.enabled
                    ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                    : 'border border-[var(--border-strong)] bg-[#2a2d33] text-[#b4bac6]'
                }`}
              >
                {eq.enabled ? 'On' : 'Off'}
              </button>
            </div>

            {/* Preset Select */}
            <div className="flex items-center gap-2">
              <label htmlFor="eq-preset-select" className="text-[11.5px] text-[#a8adb8] shrink-0">
                Preset
              </label>
              <select
                id="eq-preset-select"
                value={eq.presetId}
                onChange={(e) => onApplyEqPreset(e.target.value)}
                className="h-8 flex-1 rounded-md border border-[var(--border-subtle)] bg-[#181a1d] px-2.5 text-[12px] text-[#f1f2f4] focus:border-[var(--accent)] focus:outline-none"
              >
                {EQ_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
                {eq.presetId === 'custom' && <option value="custom">Custom</option>}
              </select>
              <button
                type="button"
                onClick={() => onApplyEqPreset('flat')}
                className="btn-press flex h-8 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[#282b31] px-2 text-[11px] text-[#d5d9e2] hover:bg-[#333740]"
              >
                <RotateCcw className="h-3 w-3" />
                Flat
              </button>
            </div>

            {/* Preamp & Stereo Balance */}
            <div className="space-y-3 rounded-lg bg-[#181a1d] p-3">
              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#a8adb8]">Preamp Gain</span>
                  <span className="font-mono text-[#e1e4ea] tabular">
                    {eq.preamp > 0 ? `+${eq.preamp}` : eq.preamp} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eq.preamp}
                  onChange={(e) => onUpdateEq({ preamp: Number(e.target.value), presetId: 'custom' })}
                  className="rjsp-slider w-full"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#a8adb8]">Stereo Balance</span>
                  <span className="font-mono text-[#e1e4ea] tabular">
                    {eq.stereoPan === 0
                      ? 'Center'
                      : eq.stereoPan < 0
                        ? `L ${Math.round(Math.abs(eq.stereoPan) * 100)}%`
                        : `R ${Math.round(eq.stereoPan * 100)}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={eq.stereoPan}
                  onChange={(e) => onUpdateEq({ stereoPan: Number(e.target.value) })}
                  className="rjsp-slider w-full"
                />
              </label>
            </div>

            {/* 10 Frequency Band Faders */}
            <div className="space-y-2 rounded-lg bg-[#181a1d] p-3">
              <div className="flex items-center justify-between text-[10.5px] text-[#7f8694]">
                <span>Frequency</span>
                <span>-12 dB to +12 dB</span>
              </div>
              <div className="space-y-2.5 pt-1">
                {EQ_FREQUENCIES.map((hz, idx) => {
                  const val = eq.bands[idx] ?? 0;
                  return (
                    <div key={hz} className="flex items-center gap-2.5">
                      <span className="w-8 shrink-0 font-mono text-[11px] text-[#9ea4b0] tabular">
                        {hz}
                      </span>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={val}
                        aria-label={`${hz} Hz equalizer band`}
                        onChange={(e) => {
                          const next = [...eq.bands];
                          next[idx] = Number(e.target.value);
                          onUpdateEq({ bands: next, presetId: 'custom' });
                        }}
                        className="rjsp-eq-slider flex-1"
                      />
                      <span className="w-10 shrink-0 text-right font-mono text-[11px] text-[#d5d9e2] tabular">
                        {val > 0 ? `+${val}` : val}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
