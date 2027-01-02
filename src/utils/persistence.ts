import type { MediaItem, ResumeEntry } from '../types/media';
import { getMediaResumeKey, sanitizePersistedQueue } from './playlist';

const RESUME_STORAGE_KEY = 'rjsp_player_resume_v1';
const QUEUE_STORAGE_KEY = 'rjsp_player_queue_v1';
const MAX_RESUME_ENTRIES = 120;

export function upsertResumeEntry(
  map: Record<string, ResumeEntry>,
  item: Pick<MediaItem, 'sourceType' | 'url' | 'nativePath' | 'title' | 'fileSize' | 'isLive'>,
  time: number,
  duration: number,
  now = Date.now()
): Record<string, ResumeEntry> {
  if (item.isLive || !Number.isFinite(time) || !Number.isFinite(duration) || duration <= 8) {
    return map;
  }

  const key = getMediaResumeKey(item);
  // If user just started (< 3s) or finished (within 5s of end), clear stored resume point
  if (time < 3 || time >= duration - 5) {
    if (!map[key]) return map;
    const next = { ...map };
    delete next[key];
    return next;
  }

  const existing = map[key];
  if (
    existing &&
    Math.abs(existing.time - time) < 1 &&
    Math.abs(existing.duration - duration) < 1
  ) {
    return map;
  }

  const next: Record<string, ResumeEntry> = {
    ...map,
    [key]: { key, time, duration, updatedAt: now },
  };

  const keys = Object.keys(next);
  if (keys.length > MAX_RESUME_ENTRIES) {
    const sorted = keys.sort((a, b) => next[b].updatedAt - next[a].updatedAt);
    const trimmed: Record<string, ResumeEntry> = {};
    for (const k of sorted.slice(0, MAX_RESUME_ENTRIES)) {
      trimmed[k] = next[k];
    }
    return trimmed;
  }

  return next;
}

export function getResumeTimeForItem(
  map: Record<string, ResumeEntry>,
  item: Pick<MediaItem, 'sourceType' | 'url' | 'nativePath' | 'title' | 'fileSize' | 'isLive'>
): number {
  if (item.isLive) return 0;
  const entry = map[getMediaResumeKey(item)];
  if (!entry || !Number.isFinite(entry.time) || entry.time < 3) return 0;
  if (entry.duration > 0 && entry.time >= entry.duration - 5) return 0;
  return entry.time;
}

export function loadResumeMap(): Record<string, ResumeEntry> {
  try {
    const raw = localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ResumeEntry>) : {};
  } catch {
    return {};
  }
}

export function saveResumeMap(map: Record<string, ResumeEntry>): void {
  try {
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPersistedQueueState(): { queue: MediaItem[]; activeId: string | null } {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return { queue: [], activeId: null };
    const parsed = JSON.parse(raw) as { queue?: unknown; activeId?: unknown };
    const queue = sanitizePersistedQueue(parsed?.queue);
    const activeId =
      typeof parsed?.activeId === 'string' && queue.some((q) => q.id === parsed.activeId)
        ? parsed.activeId
        : queue[0]?.id ?? null;
    return { queue, activeId };
  } catch {
    return { queue: [], activeId: null };
  }
}

export function savePersistedQueueState(queue: MediaItem[], activeId: string | null): void {
  try {
    const persistable = sanitizePersistedQueue(queue);
    const validActiveId = persistable.some((q) => q.id === activeId) ? activeId : null;
    localStorage.setItem(
      QUEUE_STORAGE_KEY,
      JSON.stringify({ queue: persistable, activeId: validActiveId })
    );
  } catch {
    // Ignore storage quota errors
  }
}
