import { Volume2, VolumeX, Gauge, Captions, FastForward, Info, Layers } from 'lucide-react';
import type { StageOsdState } from '../types/media';

interface StageOsdProps {
  osd: StageOsdState | null;
  lightweightMode: boolean;
  clearTopBar?: boolean;
}

export function StageOsd({ osd, lightweightMode, clearTopBar = false }: StageOsdProps) {
  if (!osd) return null;

  const Icon =
    osd.kind === 'mute'
      ? VolumeX
      : osd.kind === 'volume'
        ? Volume2
        : osd.kind === 'speed'
          ? Gauge
          : osd.kind === 'subtitle'
            ? Captions
            : osd.kind === 'seek'
              ? FastForward
              : osd.kind === 'track'
                ? Layers
                : Info;

  return (
    <div
      key={osd.id}
      data-testid="stage-osd"
      role="status"
      aria-live="polite"
      className={`pointer-events-none absolute right-4 ${
        clearTopBar ? 'top-14' : 'top-4'
      } z-30 flex min-w-[156px] max-w-[260px] flex-col gap-1.5 rounded-lg border border-white/12 bg-[#1a1c20]/90 px-3.5 py-2.5 shadow-2xl shadow-black/60 ${
        lightweightMode ? '' : 'backdrop-blur-md transition-all duration-150'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span className="truncate text-[12px] font-medium text-[#e8ebf0]">{osd.label}</span>
        </div>
        {osd.value && (
          <span className="shrink-0 font-mono text-[12px] font-semibold text-white tabular">
            {osd.value}
          </span>
        )}
      </div>

      {typeof osd.percent === 'number' && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div
            style={{ width: `${Math.max(0, Math.min(100, osd.percent))}%` }}
            className="h-full rounded-full bg-[var(--accent)]"
          />
        </div>
      )}
    </div>
  );
}
