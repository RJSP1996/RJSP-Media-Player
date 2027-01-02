# RJSP Media Player — Windows Desktop Build Kit (v1.6)

Made by: **(RJSP) Rodney Jan S. Parian**

## Architecture
- **One Shared UI**: Both the Google AI Studio Web UI Preview and the native Windows Electron desktop app render the exact same React + Tailwind CSS production bundle (`dist/`). The Build Kit download action is shown only in Web Preview.
- **Universal Codec Playback**: Bundled Windows `bin/ffmpeg.exe` and `bin/ffprobe.exe` (v6.1) probe MKV, AVI, FLV, WMV, TS, HEVC, AC3, DTS, and RTSP/RTMP sources and serve live remuxed streams over a token-authenticated localhost loopback server, including multi-track audio and embedded subtitle extraction.
- **Native Windows Shell**: `electron/main.cjs` launches a frameless dark grey window with native minimize/maximize/restore/close controls, Always-on-Top (`T`), Mini-Player (`W`), single-instance lock, multi-monitor bounds clamping, automatic resolution & DPI scaling adaptation, and command-line/Explorer file launch support.
- **3D Application Icon**: Generated master 3D modeled icon converted into rounded transparent PNGs (`16×16` to `256×256`) and a multi-resolution `build/icons/icon.ico` automatically embedded into the `.exe`, NSIS installer, Start Menu shortcut, Desktop shortcut, taskbar, and file associations.

## Version Management
Both the program version and Build Kit version are stored in `version.json` (`1.6` / `1.6.0`).
To bump **both** together for a new release:
```bash
node scripts/bump-version.mjs 1.6
```
This synchronizes `version.json`, `package.json`, `electron-builder.yml`, `scripts/installer.nsi`, `scripts/build-installer.bat`, `server.ts`, `scripts/prepare-build-kit.mjs`, and `BUILD_WINDOWS.md`, and cleans up outdated Build Kit archives.

## Building the Windows Installer (`.exe`)
### Option A — Self-Contained Offline Build Kit (Zero Extra Downloads)
Extract the downloaded `RJSP-Media-Player-Build-Kit-v1.6-win64.zip` and double-click **`BUILD-INSTALLER.bat`** (or run `scripts\build-installer.bat`).
It uses the bundled Windows Electron runtime, DLLs, `ffmpeg.exe`, `ffprobe.exe`, `rcedit-x64.exe`, `build/icons/icon.ico`, `dist/`, and `tools/nsis/makensis.exe` to produce:
`release\v1.6\RJSP-Media-Player-Setup-v1.6-x64.exe`

During setup, the installer defaults to **`C:\Program Files\RJSP Media Player`** and provides setup checkboxes to:
- **Create Desktop Shortcut**
- **Register Video & Audio Formats** (`.mp4`, `.mkv`, `.webm`, `.mov`, `.avi`, `.flv`, `.wmv`, `.m4v`, `.ts`, `.mp3`, `.flac`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.opus`)
- **Set as Default Video & Audio Player** (makes RJSP Media Player the default handler for supported video and audio files)

### Option B — Full Rebuild from Source via Node.js & electron-builder
Run the automated Build Kit script on Windows (requires Node.js 20+):
```bat
scripts\build-windows.bat
```
Or run manually step by step:
```bash
npm install
npm run build
npm install --no-save sharp electron electron-builder
node scripts/generate-icons.mjs
npx electron-builder --win nsis --x64 --config electron-builder.yml
```
The installer is output to `release/v1.6/RJSP-Media-Player-Setup-v1.6-x64.exe`.

## Notes on Formats
- **Web Preview**: MP4, WebM, MOV, M4V, OGV, MP3, FLAC, WAV, OGG, Opus, AAC, M4A, HLS (`.m3u8`), M3U playlists, and SRT/VTT/ASS subtitles.
- **Native Windows Desktop (with bundled FFmpeg 6.1)**: All Web Preview formats plus MKV, AVI, FLV, WMV, MPEG-TS, HEVC/H.265, AC3, DTS, multi-track audio switching, embedded subtitle extraction, chapter markers, and RTSP/RTMP network streams.
