# RJSP Medial Player — Windows Desktop Build Kit (v1.0)

Made by: **(RJSP) Rodney Jan S. Parian**

## Architecture
- **One Shared UI**: Both the Google AI Studio Web UI Preview and the native Windows Electron desktop app render the exact same React + Tailwind CSS production bundle (`dist/`).
- **Native Windows Shell**: `electron/main.cjs` launches a frameless dark grey window with native minimize/maximize/restore/close controls, single-instance lock, multi-monitor bounds clamping, automatic resolution & DPI scaling adaptation, and native file/subtitle open dialogs.
- **3D Application Icon**: Generated master 3D modeled icon at `src/assets/images/rjsp_icon_3d_model_1798692219492.jpg`, converted into rounded transparent PNGs (`16×16` to `256×256`) and a multi-resolution `build/icons/icon.ico` automatically embedded into the `.exe`, NSIS installer, Start Menu shortcut, Desktop shortcut, taskbar, and file associations.

## Version Management (Starts at 1.0)
Both the program version and Build Kit version are stored in `version.json` starting at `1.0` (`1.0.0`).
To bump **both** together for a new release:
```bash
node scripts/bump-version.mjs 1.1
```
This synchronizes `version.json`, `package.json`, and `electron-builder.yml`.

## Building the Windows Installer (`.exe`)
### Option A — Self-Contained Offline Build Kit (Zero Extra Downloads)
Extract the downloaded `RJSP-Medial-Player-Build-Kit-v1.0-win64.zip` and double-click **`BUILD-INSTALLER.bat`** (or run `scripts\build-installer.bat`).
It uses the bundled Windows Electron runtime, DLLs (`ffmpeg.dll`, `d3dcompiler_47.dll`, `libEGL.dll`, `libGLESv2.dll`, `vk_swiftshader.dll`, `vulkan-1.dll`), `rcedit-x64.exe`, `build/icons/icon.ico`, `dist/`, and `tools/nsis/makensis.exe` to produce:
`release\v1.0\RJSP-Medial-Player-Setup-v1.0-x64.exe`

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
The installer is output to `release/v1.0/RJSP-Medial-Player-Setup-v1.0-x64.exe`.

## Testing the Native Electron Window Locally
```bash
npm run build
npx electron electron/main.cjs
```

## Notes on Formats
- **Web Preview & Electron**: MP4, WebM, MOV, M4V, OGV, MP3, FLAC, WAV, OGG, Opus, AAC, M4A, HLS (`.m3u8`), M3U playlists, and SRT/VTT/ASS subtitles.
- **Extended Desktop Codecs (RTSP/RTMP/AC3/DTS)**: Optional FFmpeg/libVLC helper integration can be bundled alongside Electron in `extraResources` when targeting legacy broadcast codecs.
