import { memo, useState } from 'react';
import { X, RotateCcw, Globe, Monitor, Download } from 'lucide-react';
import { APP_ICON_URL, ACCENT_THEMES, KEYBOARD_SHORTCUTS, SUPPORTED_FORMATS } from '../data/seed';
import { APP_VERSION_INFO } from '../config/version';
import { validateStreamUrl } from '../utils/playlist';
import type { DisplayProfile } from '../utils/display';
import type {
  AccentId,
  ActiveModal,
  AppSettings,
  AspectRatioMode,
  CloudStream,
  VideoEffects,
} from '../types/media';

export interface BuildKitInfoResponse {
  ready: boolean;
  filename: string;
  version: string;
  displayVersion: string;
  buildKitVersion: string;
  sizeBytes: number;
  sizeFormatted: string;
  chunkSizeBytes?: number;
  includes: string[];
}

interface ModalsProps {
  activeModal: ActiveModal;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  displayProfile: DisplayProfile;
  videoFx: VideoEffects;
  onUpdateVideoFx: (patch: Partial<VideoEffects>) => void;
  onResetVideoFx: () => void;
  onConnectStream: (stream: CloudStream, playNow: boolean) => void;
  onImportM3uFile: () => void;
  showBuildKit: boolean;
  buildKitInfo: BuildKitInfoResponse | null;
  buildKitProgress: number | null;
  onDownloadBuildKit: () => void;
}

function ModalFrame({
  title,
  onClose,
  widthClass = 'max-w-lg',
  children,
}: {
  title: string;
  onClose: () => void;
  widthClass?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div
        className={`flex max-h-[88vh] w-full ${widthClass} flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[#222529] shadow-2xl shadow-black/70`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2 className="text-[15px] font-semibold tracking-tight text-[#f1f2f4]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="btn-press flex h-7 w-7 items-center justify-center rounded-md text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="rjsp-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export const Modals = memo(function Modals({
  activeModal,
  onClose,
  settings,
  onUpdateSettings,
  onResetSettings,
  displayProfile,
  videoFx,
  onUpdateVideoFx,
  onResetVideoFx,
  onConnectStream,
  onImportM3uFile,
  showBuildKit,
  buildKitInfo,
  buildKitProgress,
  onDownloadBuildKit,
}: ModalsProps) {
  const [streamUrl, setStreamUrl] = useState('');
  const [streamName, setStreamName] = useState('');
  const [streamCategory, setStreamCategory] = useState('Custom Stream');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [saveStreamBookmark, setSaveStreamBookmark] = useState(true);

  if (!activeModal) return null;

  if (activeModal === 'stream') {
    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const check = validateStreamUrl(streamUrl);
      if (!check.valid) {
        setStreamError(check.error || 'Invalid stream URL.');
        return;
      }
      setStreamError(null);

      const newStream: CloudStream = {
        id: `stream-${Date.now()}`,
        name:
          streamName.trim() ||
          check.normalizedUrl.split('/').pop()?.split('?')[0] ||
          'Cloud Stream',
        url: check.normalizedUrl,
        protocol: check.protocol,
        category: streamCategory.trim() || 'Custom Stream',
        kind: /\.(mp3|flac|wav|ogg|aac|m4a|opus)(\?|$)/i.test(check.normalizedUrl)
          ? 'audio'
          : 'video',
        isLive: check.isLiveHint,
        createdAt: Date.now(),
      };

      onConnectStream(newStream, saveStreamBookmark);
      setStreamUrl('');
      setStreamName('');
      onClose();
    };

    return (
      <ModalFrame title="Open Cloud / Network Stream" onClose={onClose} widthClass="max-w-lg">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="stream-url-input" className="text-[12px] font-medium text-[#d5d9e2]">
              Stream URL
            </label>
            <input
              id="stream-url-input"
              type="text"
              value={streamUrl}
              onChange={(e) => {
                setStreamUrl(e.target.value);
                if (streamError) setStreamError(null);
              }}
              placeholder="https://example.com/stream/master.m3u8"
              className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[#181a1d] px-3 font-mono text-[12px] text-[#f1f2f4] placeholder:text-[#666d7a] focus:border-[var(--accent)] focus:outline-none"
            />
            {streamError && (
              <p className="text-[11.5px] text-[#e07a5f]" role="alert">
                {streamError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="stream-name-input" className="text-[12px] font-medium text-[#d5d9e2]">
                Display Name (optional)
              </label>
              <input
                id="stream-name-input"
                type="text"
                value={streamName}
                onChange={(e) => setStreamName(e.target.value)}
                placeholder="Evening Cinema Stream"
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[#181a1d] px-3 text-[12.5px] text-[#f1f2f4] placeholder:text-[#666d7a] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="stream-category-input"
                className="text-[12px] font-medium text-[#d5d9e2]"
              >
                Category
              </label>
              <input
                id="stream-category-input"
                type="text"
                value={streamCategory}
                onChange={(e) => setStreamCategory(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[#181a1d] px-3 text-[12.5px] text-[#f1f2f4] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#c7ccd6]">
            <input
              type="checkbox"
              checked={saveStreamBookmark}
              onChange={(e) => setSaveStreamBookmark(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-[#181a1d] accent-[var(--accent)]"
            />
            Save this stream to Cloud bookmarks
          </label>

          <p className="rounded-lg bg-[#181a1d] p-3 text-[11.5px] leading-relaxed text-[#9ea4b0]">
            Supports direct HTTP/HTTPS media (.mp4, .webm, .mp3, .flac) and adaptive HLS (.m3u8) in
            both Web Preview and native Windows Electron. RTSP/RTMP links are stored and routed via
            the desktop FFmpeg/libVLC helper.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onImportM3uFile}
              className="btn-press rounded-lg border border-[var(--border-strong)] bg-[#2a2d33] px-3 py-1.5 text-[12px] font-medium text-[#e1e4ea] hover:bg-[#343840]"
            >
              Import .M3U Playlist
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-press rounded-lg px-3 py-1.5 text-[12px] font-medium text-[#a8adb8] hover:bg-white/[0.06] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-press flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
              >
                <Globe className="h-3.5 w-3.5" />
                Connect & Play
              </button>
            </div>
          </div>
        </form>
      </ModalFrame>
    );
  }

  if (activeModal === 'videoFx') {
    const aspectOptions: Array<{ id: AspectRatioMode; label: string }> = [
      { id: 'auto', label: 'Auto' },
      { id: '16:9', label: '16:9' },
      { id: '4:3', label: '4:3' },
      { id: '21:9', label: '21:9' },
      { id: 'fill', label: 'Fill' },
    ];

    return (
      <ModalFrame title="Video Adjustments & Aspect Ratio" onClose={onClose} widthClass="max-w-md">
        <div className="space-y-4">
          <div>
            <span className="text-[12px] font-medium text-[#d5d9e2]">Aspect Ratio</span>
            <div className="mt-2 grid grid-cols-5 gap-1 rounded-lg bg-[#181a1d] p-1">
              {aspectOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateVideoFx({ aspectRatio: opt.id })}
                  className={`btn-press rounded-md py-1.5 text-[11.5px] font-medium ${
                    videoFx.aspectRatio === opt.id
                      ? 'bg-[var(--accent)] text-[var(--accent-text)]'
                      : 'text-[#a8adb8] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-lg bg-[#181a1d] p-3.5">
            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-[#a8adb8]">Brightness</span>
                <span className="font-mono text-[#e1e4ea] tabular">
                  {Math.round(videoFx.brightness * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.05}
                value={videoFx.brightness}
                onChange={(e) => onUpdateVideoFx({ brightness: Number(e.target.value) })}
                className="rjsp-slider"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-[#a8adb8]">Contrast</span>
                <span className="font-mono text-[#e1e4ea] tabular">
                  {Math.round(videoFx.contrast * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.05}
                value={videoFx.contrast}
                onChange={(e) => onUpdateVideoFx({ contrast: Number(e.target.value) })}
                className="rjsp-slider"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-[#a8adb8]">Saturation</span>
                <span className="font-mono text-[#e1e4ea] tabular">
                  {Math.round(videoFx.saturation * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={videoFx.saturation}
                onChange={(e) => onUpdateVideoFx({ saturation: Number(e.target.value) })}
                className="rjsp-slider"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11.5px]">
                <span className="text-[#a8adb8]">Hue Shift</span>
                <span className="font-mono text-[#e1e4ea] tabular">{videoFx.hue}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={5}
                value={videoFx.hue}
                onChange={(e) => onUpdateVideoFx({ hue: Number(e.target.value) })}
                className="rjsp-slider"
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdateVideoFx({ mirrorX: !videoFx.mirrorX })}
              aria-pressed={videoFx.mirrorX}
              className={`btn-press flex-1 rounded-lg border py-1.5 text-[12px] font-medium ${
                videoFx.mirrorX
                  ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[#2a2d33] text-[#d5d9e2]'
              }`}
            >
              Mirror Horizontal
            </button>
            <button
              type="button"
              onClick={() => onUpdateVideoFx({ flipY: !videoFx.flipY })}
              aria-pressed={videoFx.flipY}
              className={`btn-press flex-1 rounded-lg border py-1.5 text-[12px] font-medium ${
                videoFx.flipY
                  ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[#2a2d33] text-[#d5d9e2]'
              }`}
            >
              Flip Vertical
            </button>
          </div>

          <div className="flex justify-between pt-1">
            <button
              type="button"
              onClick={onResetVideoFx}
              className="btn-press flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] text-[#a8adb8] hover:bg-white/[0.06] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Image
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-press rounded-lg bg-[var(--accent)] px-4 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)]"
            >
              Done
            </button>
          </div>
        </div>
      </ModalFrame>
    );
  }

  if (activeModal === 'settings') {
    const accents = Object.keys(ACCENT_THEMES) as AccentId[];
    return (
      <ModalFrame title="Preferences" onClose={onClose} widthClass="max-w-lg">
        <div className="space-y-5">
          {/* Accent Color */}
          <div>
            <h3 className="text-[12.5px] font-semibold text-[#f1f2f4]">Interface Accent</h3>
            <p className="mt-0.5 text-[11.5px] text-[#8d95a4]">
              Applies identically in Web Preview and native Windows desktop window.
            </p>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {accents.map((id) => {
                const theme = ACCENT_THEMES[id];
                const selected = settings.accent === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onUpdateSettings({ accent: id })}
                    aria-pressed={selected}
                    className={`btn-press flex flex-col items-center gap-1.5 rounded-lg border p-2 text-[11px] ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-white'
                        : 'border-[var(--border-subtle)] bg-[#181a1d] text-[#a8adb8] hover:bg-[#2a2d33]'
                    }`}
                  >
                    <span
                      style={{ backgroundColor: theme.accent }}
                      className="h-5 w-5 rounded-full ring-1 ring-white/20"
                    />
                    <span className="truncate max-w-full">{theme.label.split(' ')[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Monitor & Resolution Auto-Adaptation Readout */}
          <div className="rounded-lg bg-[#181a1d] p-3.5">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#f1f2f4]">
              <Monitor className="h-4 w-4 text-[var(--accent)]" />
              Auto-Adaptive Display Profile
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-y-2 text-[11.5px]">
              <span className="text-[#8d95a4]">Detected Tier</span>
              <span className="text-right font-medium text-[#e8ebf0]">
                {displayProfile.tierLabel}
              </span>
              <span className="text-[#8d95a4]">Window Viewport</span>
              <span className="text-right font-mono text-[#e8ebf0] tabular">
                {displayProfile.viewportWidth}×{displayProfile.viewportHeight}
              </span>
              <span className="text-[#8d95a4]">Monitor Work Area</span>
              <span className="text-right font-mono text-[#e8ebf0] tabular">
                {displayProfile.screenWidth}×{displayProfile.screenHeight}
              </span>
              <span className="text-[#8d95a4]">Display Scaling</span>
              <span className="text-right font-mono text-[#e8ebf0] tabular">
                {displayProfile.scalingPercent}%
              </span>
            </div>
          </div>

          {/* Performance & Behavior Toggles */}
          <div className="space-y-2.5">
            <h3 className="text-[12.5px] font-semibold text-[#f1f2f4]">
              Performance & Playback
            </h3>
            {[
              {
                key: 'lightweightMode' as const,
                label: 'Lightweight Mode',
                desc: 'Disables blur filters and canvas visualizer to minimize CPU/GPU usage.',
              },
              {
                key: 'showVisualizer' as const,
                label: 'Audio Frequency Visualizer',
                desc: 'Shows live lightweight spectrum bars during audio-only playback.',
              },
              {
                key: 'hardwareAcceleration' as const,
                label: 'Hardware Video Decoding',
                desc: 'Preferred decoding path for native Windows Electron builds.',
              },
              {
                key: 'rememberPosition' as const,
                label: 'Remember Queue & Settings',
                desc: 'Automatically saves preferences, bookmarks, and EQ locally.',
              },
              {
                key: 'autoCollapseDrawer' as const,
                label: 'Auto-Collapse Right Panel',
                desc: 'Automatically collapses the side panel during playback or when clicking the stage.',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-start justify-between gap-4 rounded-lg bg-[#181a1d] px-3 py-2.5"
              >
                <div>
                  <div className="text-[12.5px] font-medium text-[#e8ebf0]">{item.label}</div>
                  <div className="text-[11px] text-[#8d95a4]">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings[item.key]}
                  onChange={(e) => onUpdateSettings({ [item.key]: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
              </label>
            ))}

            <label className="flex items-center justify-between gap-4 rounded-lg bg-[#181a1d] px-3 py-2.5">
              <div>
                <div className="text-[12.5px] font-medium text-[#e8ebf0]">Arrow Seek Step</div>
                <div className="text-[11px] text-[#8d95a4]">Seconds jumped on Left / Right keys.</div>
              </div>
              <select
                value={settings.seekStepSeconds}
                onChange={(e) => onUpdateSettings({ seekStepSeconds: Number(e.target.value) })}
                className="h-8 rounded border border-[var(--border-subtle)] bg-[#25282c] px-2 font-mono text-[12px] text-[#f1f2f4] tabular"
              >
                <option value={5}>5s</option>
                <option value={10}>10s</option>
                <option value={15}>15s</option>
                <option value={30}>30s</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
            <span className="font-mono text-[11px] text-[#7f8694] tabular">
              Program v{APP_VERSION_INFO.displayVersion} · Build Kit v
              {APP_VERSION_INFO.buildKitVersion}
            </span>
            <button
              type="button"
              onClick={onResetSettings}
              className="btn-press rounded-lg px-3 py-1.5 text-[12px] text-[#a8adb8] hover:bg-white/[0.06] hover:text-white"
            >
              Reset Defaults
            </button>
          </div>
        </div>
      </ModalFrame>
    );
  }

  if (activeModal === 'formats') {
    return (
      <ModalFrame title="Supported Media & Streaming Formats" onClose={onClose} widthClass="max-w-lg">
        <div className="divide-y divide-[var(--border-subtle)]">
          {SUPPORTED_FORMATS.map((row) => (
            <div key={row.group} className="py-3 first:pt-0 last:pb-0">
              <h3 className="text-[12.5px] font-semibold text-[#f1f2f4]">{row.group}</h3>
              <p className="mt-1 font-mono text-[11.5px] leading-relaxed text-[var(--accent)]">
                {row.formats}
              </p>
              <p className="mt-1 text-[11.5px] text-[#9ea4b0]">{row.notes}</p>
            </div>
          ))}
        </div>
      </ModalFrame>
    );
  }

  if (activeModal === 'shortcuts') {
    return (
      <ModalFrame title="Keyboard Shortcuts" onClose={onClose} widthClass="max-w-md">
        <ul className="divide-y divide-[var(--border-subtle)]">
          {KEYBOARD_SHORTCUTS.map((sc) => (
            <li key={sc.key} className="flex items-center justify-between py-2 text-[12.5px]">
              <span className="text-[#d5d9e2]">{sc.action}</span>
              <kbd className="rounded border border-[var(--border-strong)] bg-[#181a1d] px-2 py-0.5 font-mono text-[11px] text-[#f1f2f4]">
                {sc.key}
              </kbd>
            </li>
          ))}
        </ul>
      </ModalFrame>
    );
  }

  // About Modal
  return (
    <ModalFrame title="About RJSP Media Player" onClose={onClose} widthClass="max-w-md">
      <div className="flex flex-col items-center text-center">
        <img
          src={APP_ICON_URL}
          alt="RJSP Media Player 3D icon"
          referrerPolicy="no-referrer"
          className="h-24 w-24 rounded-2xl object-cover shadow-2xl shadow-black/60 ring-1 ring-white/15"
        />
        <h3 className="mt-4 text-[19px] font-bold tracking-tight text-[#f1f2f4]">
          {APP_VERSION_INFO.appName}
        </h3>
        <p className="mt-1 text-[13px] font-medium text-[var(--accent)]">
          Made by: {APP_VERSION_INFO.author}
        </p>
        <p className="mt-1 font-mono text-[11.5px] text-[#9ea4b0] tabular">
          Version {APP_VERSION_INFO.displayVersion} ({APP_VERSION_INFO.version}) · Build Kit v
          {APP_VERSION_INFO.buildKitVersion}
        </p>

        <p className="mt-4 text-[12.5px] leading-relaxed text-[#b4bac6]">
          A lightweight modern desktop media player built with one shared React interface running
          identically across Web Preview and native Windows Electron. Includes hardware-accelerated
          playback, real-time SRT/VTT/ASS subtitle syncing, 10-band equalizer with 200% boost, and
          HLS cloud streaming.
        </p>

        <div className="mt-5 w-full rounded-lg bg-[#181a1d] p-3 text-left text-[11.5px] space-y-1.5">
          <div className="flex justify-between">
            <span className="text-[#8d95a4]">Runtime Environment</span>
            <span className="text-[#e8ebf0]">
              {window.electronAPI?.isElectron ? 'Native Windows Electron' : 'Shared Web UI Preview'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8d95a4]">Display Profile</span>
            <span className="font-mono text-[#e8ebf0] tabular">
              {displayProfile.tierLabel} · {displayProfile.scalingPercent}%
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#8d95a4]">Release Date</span>
            <span className="font-mono text-[#e8ebf0] tabular">{APP_VERSION_INFO.releaseDate}</span>
          </div>
        </div>

        {showBuildKit && (
          <button
            type="button"
            onClick={onDownloadBuildKit}
            disabled={buildKitProgress !== null}
            className="btn-press mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-hover)] disabled:opacity-75"
          >
            <Download className="h-4 w-4" />
            {buildKitProgress !== null
              ? `Downloading Build Kit ZIP... ${buildKitProgress}%`
              : `Download Windows Build Kit ZIP${buildKitInfo?.ready ? ` (${buildKitInfo.sizeFormatted})` : ''}`}
          </button>
        )}
      </div>
    </ModalFrame>
  );
});
