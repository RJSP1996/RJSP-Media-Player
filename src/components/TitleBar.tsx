import { memo, useEffect, useRef, useState } from 'react';
import { Minus, Square, Copy, X, Download, Pin, PinOff, PanelBottomClose, Check } from 'lucide-react';
import { APP_ICON_URL } from '../data/seed';
import type { ActiveModal, DrawerTab, MediaAudioTrack } from '../types/media';

interface MenuEntry {
  label: string;
  shortcut?: string;
  action: () => void;
  divider?: boolean;
  checked?: boolean;
  disabled?: boolean;
}

interface TitleBarProps {
  currentTitle: string;
  isMaximized: boolean;
  isFullscreen: boolean;
  miniMode: boolean;
  alwaysOnTop: boolean;
  showBuildKit: boolean;
  buildKitSizeLabel: string;
  buildKitProgress: number | null;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  onToggleMiniMode: () => void;
  onToggleAlwaysOnTop: () => void;
  onOpenLocalFiles: () => void;
  onOpenSubtitleFile: () => void;
  onDownloadBuildKit: () => void;
  onOpenModal: (modal: ActiveModal) => void;
  onOpenDrawerTab: (tab: DrawerTab) => void;
  onToggleDrawer: () => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleFullscreen: () => void;
  onShiftSubtitle: (deltaMs: number) => void;
  onResetSubtitle: () => void;
  onSetSpeed: (rate: number) => void;
  onSnapshot: () => void;
  onToggleMute: () => void;
  audioTracks: MediaAudioTrack[];
  activeAudioTrackId: string | null;
  onSelectAudioTrack: (trackId: string) => void;
  onCycleAudioTrack: () => void;
}

export const TitleBar = memo(function TitleBar({
  currentTitle,
  isMaximized,
  isFullscreen,
  miniMode,
  alwaysOnTop,
  showBuildKit,
  buildKitSizeLabel,
  buildKitProgress,
  onMinimize,
  onToggleMaximize,
  onClose,
  onToggleMiniMode,
  onToggleAlwaysOnTop,
  onOpenLocalFiles,
  onOpenSubtitleFile,
  onDownloadBuildKit,
  onOpenModal,
  onOpenDrawerTab,
  onToggleDrawer,
  onTogglePlay,
  onStop,
  onNext,
  onPrevious,
  onToggleFullscreen,
  onShiftSubtitle,
  onResetSubtitle,
  onSetSpeed,
  onSnapshot,
  onToggleMute,
  audioTracks,
  activeAudioTrackId,
  onSelectAudioTrack,
  onCycleAudioTrack,
}: TitleBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!menuContainerRef.current?.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const menus: Record<string, MenuEntry[]> = {
    Media: [
      { label: 'Open Local Media...', shortcut: 'O', action: onOpenLocalFiles },
      { label: 'Open Cloud Stream...', action: () => onOpenModal('stream') },
      { label: 'Load Subtitle File...', action: onOpenSubtitleFile, divider: true },
      ...(showBuildKit
        ? [{ label: 'Download Windows Build Kit (.zip)', action: onDownloadBuildKit, divider: true }]
        : []),
      { label: 'Supported Formats', action: () => onOpenModal('formats'), divider: !showBuildKit },
      { label: 'Preferences...', action: () => onOpenModal('settings'), divider: true },
    ],
    Playback: [
      { label: 'Play / Pause', shortcut: 'Space', action: onTogglePlay },
      { label: 'Stop', shortcut: 'S', action: onStop },
      { label: 'Previous Track', action: onPrevious, divider: true },
      { label: 'Next Track', shortcut: 'N', action: onNext },
      { label: 'Speed 0.75×', action: () => onSetSpeed(0.75), divider: true },
      { label: 'Speed Normal (1.0×)', action: () => onSetSpeed(1) },
      { label: 'Speed 1.5×', action: () => onSetSpeed(1.5) },
      { label: 'Speed 2.0×', action: () => onSetSpeed(2) },
    ],
    Subtitle: [
      { label: 'Load Subtitle (.srt / .vtt / .ass)...', action: onOpenSubtitleFile },
      { label: 'Subtitle Sync Panel', action: () => onOpenDrawerTab('subtitles') },
      { label: 'Delay +50ms (Later)', shortcut: 'H', action: () => onShiftSubtitle(50), divider: true },
      { label: 'Advance -50ms (Earlier)', shortcut: 'G', action: () => onShiftSubtitle(-50) },
      { label: 'Reset Offset (0ms)', action: onResetSubtitle },
    ],
    Audio: [
      ...(audioTracks.length > 0
        ? [
            ...audioTracks.map((tr) => ({
              label: tr.label,
              checked: tr.id === activeAudioTrackId,
              action: () => onSelectAudioTrack(tr.id),
            })),
            ...(audioTracks.length > 1
              ? [
                  {
                    label: 'Cycle Audio Track',
                    shortcut: 'B',
                    action: onCycleAudioTrack,
                    divider: true,
                  },
                ]
              : []),
          ]
        : [
            {
              label: 'Audio Track (Default)',
              checked: true,
              disabled: true,
              action: () => undefined,
            },
          ]),
      { label: '10-Band Equalizer', action: () => onOpenDrawerTab('audio'), divider: true },
      { label: 'Mute / Unmute', shortcut: 'M', action: onToggleMute },
    ],
    Video: [
      { label: 'Video Adjustments & Aspect...', action: () => onOpenModal('videoFx') },
      { label: 'Take Snapshot', action: onSnapshot },
      { label: 'Fullscreen Stage', shortcut: 'F', action: onToggleFullscreen, divider: true },
    ],
    View: [
      { label: 'Toggle Side Panel', shortcut: 'P', action: onToggleDrawer },
      { label: miniMode ? 'Exit Mini-Player' : 'Mini-Player Mode', shortcut: 'W', action: onToggleMiniMode },
      { label: alwaysOnTop ? 'Disable Always on Top' : 'Always on Top', shortcut: 'T', action: onToggleAlwaysOnTop, divider: true },
      { label: 'Queue & Library', action: () => onOpenDrawerTab('queue'), divider: true },
      { label: 'Cloud Streams', action: () => onOpenDrawerTab('cloud') },
    ],
    Help: [
      ...(showBuildKit
        ? [{ label: 'Download Windows Build Kit (.zip)', action: onDownloadBuildKit }]
        : []),
      {
        label: 'Keyboard Shortcuts',
        shortcut: '?',
        action: () => onOpenModal('shortcuts'),
        divider: showBuildKit,
      },
      { label: 'Supported Formats', action: () => onOpenModal('formats') },
      { label: 'About RJSP Media Player', action: () => onOpenModal('about'), divider: true },
    ],
  };

  const menuNames = Object.keys(menus);

  return (
    <header
      className={`${
        isFullscreen ? '' : 'app-drag'
      } relative z-40 flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] ${
        isFullscreen ? 'bg-[#1b1d20]/92 backdrop-blur-md' : 'bg-[#1b1d20]'
      } select-none`}
      role="banner"
    >
      {/* Left: 3D App Icon + Wordmark + Desktop Menu Bar */}
      <div className="flex min-w-0 flex-1 items-center">
        <button
          type="button"
          onClick={() => onOpenModal('about')}
          className="app-no-drag btn-press flex min-w-0 items-center gap-2 pl-2.5 sm:pl-3 pr-2 sm:pr-2.5 h-10 hover:bg-white/[0.04]"
          aria-label="About RJSP Media Player"
        >
          <img
            src={APP_ICON_URL}
            alt="RJSP Media Player 3D icon"
            referrerPolicy="no-referrer"
            className="h-6 w-6 shrink-0 rounded-[6px] object-cover ring-1 ring-white/15"
          />
          <span className="hidden min-[280px]:inline truncate whitespace-nowrap text-[13px] font-semibold tracking-normal text-[#f1f2f4]">
            RJSP Media Player
          </span>
        </button>

        <nav
          ref={menuContainerRef}
          aria-label="Application menus"
          className={`app-no-drag relative ${miniMode ? 'hidden' : 'hidden md:flex'} items-center`}
        >
          {menuNames.map((name) => {
            const isOpen = openMenu === name;
            return (
              <div key={name} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(isOpen ? null : name)}
                  onMouseEnter={() => {
                    if (openMenu) setOpenMenu(name);
                  }}
                  aria-expanded={isOpen}
                  aria-haspopup="menu"
                  className={`btn-press h-7 rounded px-2 text-[12px] font-medium whitespace-nowrap shrink-0 ${
                    isOpen
                      ? 'bg-[#32363d] text-white'
                      : 'text-[#a8adb8] hover:bg-white/[0.06] hover:text-[#f1f2f4]'
                  }`}
                >
                  {name}
                </button>

                {isOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-[calc(100%+4px)] z-50 min-w-[230px] rounded-lg border border-[var(--border-strong)] bg-[#24272c] py-1.5 shadow-2xl shadow-black/60"
                  >
                    {menus[name].map((entry) => (
                      <div key={entry.label}>
                        {entry.divider && (
                          <div className="my-1 border-t border-[var(--border-subtle)]" />
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          disabled={entry.disabled}
                          onClick={() => {
                            if (entry.disabled) return;
                            setOpenMenu(null);
                            entry.action();
                          }}
                          className={`btn-press flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[12px] ${
                            entry.checked
                              ? 'text-[var(--accent)] font-medium hover:bg-[var(--accent-muted)]'
                              : 'text-[#e1e4ea] hover:bg-[var(--accent-muted)] hover:text-white'
                          } ${entry.disabled ? 'opacity-65 cursor-default' : ''}`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Check
                              className={`h-3.5 w-3.5 shrink-0 ${
                                entry.checked ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                              }`}
                            />
                            <span className="truncate">{entry.label}</span>
                          </span>
                          {entry.shortcut && (
                            <span className="shrink-0 font-mono text-[11px] text-[#838a98] tabular">
                              {entry.shortcut}
                            </span>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Center: Quiet active media name (visible on wide screens) */}
      <div className="pointer-events-none hidden xl:flex min-w-0 max-w-[28%] items-center justify-center px-3">
        <span className="truncate text-[12px] text-[#838a98]">{currentTitle}</span>
      </div>

      {/* Right: Pin / Mini-Player / Build Kit Download + Native Window Controls */}
      <div className="app-no-drag flex h-full shrink-0 items-center">
        {showBuildKit && !miniMode && (
          <button
            type="button"
            onClick={onDownloadBuildKit}
            disabled={buildKitProgress !== null}
            aria-label="Download Windows Build Kit ZIP"
            className="btn-press mr-1.5 hidden sm:flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[#26292f] px-2.5 text-[11.5px] font-medium text-[#e8ebf0] hover:bg-[#31353d] disabled:opacity-75 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>
              {buildKitProgress !== null ? (
                `Downloading ${buildKitProgress}%`
              ) : (
                <>
                  Build Kit
                  {buildKitSizeLabel ? (
                    <span className="hidden sm:inline"> · {buildKitSizeLabel}</span>
                  ) : null}
                </>
              )}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleAlwaysOnTop}
          aria-label={alwaysOnTop ? 'Disable always on top' : 'Always on top'}
          aria-pressed={alwaysOnTop}
          title={alwaysOnTop ? 'Pinned on top (T)' : 'Always on top (T)'}
          className={`btn-press ${miniMode ? 'flex' : 'hidden sm:flex'} h-full w-9 items-center justify-center ${
            alwaysOnTop
              ? 'text-[var(--accent)] bg-[var(--accent-muted)]'
              : 'text-[#a8adb8] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5 opacity-80" />}
        </button>

        <button
          type="button"
          onClick={onToggleMiniMode}
          aria-label={miniMode ? 'Exit mini-player mode' : 'Enter mini-player mode'}
          aria-pressed={miniMode}
          title={miniMode ? 'Restore full player (W)' : 'Mini-Player Mode (W)'}
          className={`btn-press ${miniMode ? 'flex' : 'hidden sm:flex'} h-full w-9 items-center justify-center ${
            miniMode
              ? 'text-[var(--accent)] bg-[var(--accent-muted)]'
              : 'text-[#a8adb8] hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <PanelBottomClose className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize window"
          className="btn-press flex h-full w-8 sm:w-11 items-center justify-center text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={onToggleMaximize}
          aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
          className="btn-press flex h-full w-8 sm:w-11 items-center justify-center text-[#a8adb8] hover:bg-white/[0.08] hover:text-white"
        >
          {isMaximized ? (
            <Copy className="h-3 w-3 -scale-x-100" strokeWidth={1.75} />
          ) : (
            <Square className="h-3 w-3" strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close window"
          className="btn-press flex h-full w-8 sm:w-11 items-center justify-center text-[#a8adb8] hover:bg-[#c42b1c] hover:text-white"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
});
