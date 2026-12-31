@echo off
setlocal enabledelayedexpansion
title RJSP Media Player - Windows Installer Builder

set "NO_PAUSE=0"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"

echo ========================================================================
echo  RJSP Media Player - Self-Contained Windows Installer Builder
echo  Made by: (RJSP) Rodney Jan S. Parian
echo ========================================================================
echo.

rem Auto-detect Build Kit root folder whether launched from root BUILD-INSTALLER.bat
rem or from scripts\build-installer.bat
set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR="
if exist "!SCRIPT_DIR!version.json" (
  set "ROOT_DIR=!SCRIPT_DIR!"
) else if exist "!SCRIPT_DIR!..\version.json" (
  set "ROOT_DIR=!SCRIPT_DIR!.."
)

if "!ROOT_DIR!"=="" (
  echo [ERROR] Could not locate Build Kit root folder ^(version.json not found^).
  echo.
  echo If you opened the ZIP file inside Windows Explorer without extracting it:
  echo   1. Right-click RJSP-Media-Player-Build-Kit-v1.1-win64.zip
  echo   2. Click "Extract All..." and extract to a normal folder
  echo   3. Double-click BUILD-INSTALLER.bat inside the extracted folder
  goto :fail
)

pushd "!ROOT_DIR!"
if errorlevel 1 (
  echo [ERROR] Failed to switch to Build Kit directory: "!ROOT_DIR!"
  goto :fail
)
set "WORK_DIR=!CD!"

rem Read synchronized version metadata (falls back safely if PowerShell is restricted)
set "DISPLAY_VER="
set "SEM_VER="
for /f "usebackq delims=" %%v in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "try { (Get-Content -Raw 'version.json' | ConvertFrom-Json).displayVersion } catch {}" 2^>nul`) do set "DISPLAY_VER=%%v"
for /f "usebackq delims=" %%v in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "try { (Get-Content -Raw 'version.json' | ConvertFrom-Json).version } catch {}" 2^>nul`) do set "SEM_VER=%%v"

if "!DISPLAY_VER!"=="" set "DISPLAY_VER=1.1"
if "!SEM_VER!"=="" set "SEM_VER=1.1.0"

echo Working Directory : !WORK_DIR!
echo App / Kit Version : v!DISPLAY_VER! ^(!SEM_VER!^)
echo.

echo [1/4] Checking bundled runtime, UI build, icons, and compiler tools...
if not exist "runtime\electron-win32-x64\electron.exe" (
  echo [ERROR] Missing runtime\electron-win32-x64\electron.exe
  echo Extract the full Build Kit ZIP completely before running this script.
  goto :fail
)
if not exist "dist\index.html" (
  echo [ERROR] Missing dist\index.html
  goto :fail
)
if not exist "electron\main.cjs" (
  echo [ERROR] Missing electron\main.cjs
  goto :fail
)
if not exist "build\icons\icon.ico" (
  echo [ERROR] Missing build\icons\icon.ico
  goto :fail
)
if not exist "scripts\installer.nsi" (
  echo [ERROR] Missing scripts\installer.nsi
  goto :fail
)
if not exist "bin\ffmpeg.exe" (
  echo [ERROR] Missing bin\ffmpeg.exe
  goto :fail
)
if not exist "bin\ffprobe.exe" (
  echo [ERROR] Missing bin\ffprobe.exe
  goto :fail
)

set "MAKENSIS_EXE="
if exist "tools\nsis\makensis.exe" set "MAKENSIS_EXE=tools\nsis\makensis.exe"
if "!MAKENSIS_EXE!"=="" if exist "tools\nsis\Bin\makensis.exe" set "MAKENSIS_EXE=tools\nsis\Bin\makensis.exe"
if "!MAKENSIS_EXE!"=="" (
  echo [ERROR] Bundled NSIS compiler ^(makensis.exe^) not found under tools\nsis\.
  goto :fail
)

echo [2/4] Staging self-contained Windows application files...
if exist "build-staging\win-unpacked" (
  rmdir /s /q "build-staging\win-unpacked"
  if exist "build-staging\win-unpacked" (
    echo [ERROR] Could not clean build-staging\win-unpacked. Close any running RJSP Media Player or Explorer window using it and retry.
    goto :fail
  )
)

mkdir "build-staging\win-unpacked"
if errorlevel 1 (
  echo [ERROR] Failed to create staging folder build-staging\win-unpacked.
  goto :fail
)

xcopy "runtime\electron-win32-x64\*" "build-staging\win-unpacked\" /E /I /Y /Q >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy Electron Windows runtime and DLLs.
  goto :fail
)

if exist "build-staging\win-unpacked\resources\default_app.asar" (
  del /f /q "build-staging\win-unpacked\resources\default_app.asar"
)

set "APP_RES=build-staging\win-unpacked\resources\app"
mkdir "!APP_RES!\dist"
if errorlevel 1 goto :fail
mkdir "!APP_RES!\electron"
if errorlevel 1 goto :fail
mkdir "!APP_RES!\build\icons"
if errorlevel 1 goto :fail
mkdir "!APP_RES!\bin"
if errorlevel 1 goto :fail

xcopy "dist\*" "!APP_RES!\dist\" /E /I /Y /Q >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy compiled dist\ UI files.
  goto :fail
)
xcopy "electron\*" "!APP_RES!\electron\" /E /I /Y /Q >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy electron\ desktop wrapper files.
  goto :fail
)
xcopy "build\icons\*" "!APP_RES!\build\icons\" /E /I /Y /Q >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy 3D icon assets.
  goto :fail
)
xcopy "bin\*" "!APP_RES!\bin\" /E /I /Y /Q >nul
if errorlevel 1 (
  echo [ERROR] Failed to copy bundled FFmpeg and FFprobe binaries.
  goto :fail
)
copy /y "package.json" "!APP_RES!\package.json" >nul
if errorlevel 1 goto :fail
copy /y "version.json" "!APP_RES!\version.json" >nul
if errorlevel 1 goto :fail

echo [3/4] Naming executable and embedding 3D application icon...
if not exist "build-staging\win-unpacked\electron.exe" (
  echo [ERROR] electron.exe missing after runtime copy.
  goto :fail
)
ren "build-staging\win-unpacked\electron.exe" "RJSP Media Player.exe"
if errorlevel 1 (
  echo [ERROR] Failed to rename electron.exe to RJSP Media Player.exe.
  goto :fail
)

if exist "tools\rcedit-x64.exe" (
  "tools\rcedit-x64.exe" "build-staging\win-unpacked\RJSP Media Player.exe" ^
    --set-icon "build\icons\icon.ico" ^
    --set-file-version "!SEM_VER!" ^
    --set-product-version "!SEM_VER!" ^
    --set-version-string "ProductName" "RJSP Media Player" ^
    --set-version-string "FileDescription" "RJSP Media Player" ^
    --set-version-string "CompanyName" "(RJSP) Rodney Jan S. Parian" ^
    --set-version-string "LegalCopyright" "Copyright (c) 2026 (RJSP) Rodney Jan S. Parian"
  if errorlevel 1 (
    echo [WARNING] rcedit-x64.exe could not update executable metadata. Continuing to installer build...
  )
)

echo [4/4] Compiling standalone Windows Installer ^(.exe^) via bundled NSIS...
if not exist "release\v!DISPLAY_VER!" mkdir "release\v!DISPLAY_VER!"
if errorlevel 1 (
  echo [ERROR] Failed to create release\v!DISPLAY_VER! output directory.
  goto :fail
)

"!MAKENSIS_EXE!" /DAPP_VERSION=!SEM_VER! /DDISPLAY_VERSION=!DISPLAY_VER! "scripts\installer.nsi"
if errorlevel 1 (
  echo [ERROR] NSIS installer compilation failed. Check the messages above for details.
  goto :fail
)

set "INSTALLER_PATH=release\v!DISPLAY_VER!\RJSP-Media-Player-Setup-v!DISPLAY_VER!-x64.exe"
if not exist "!INSTALLER_PATH!" (
  echo [ERROR] Expected installer was not generated at "!INSTALLER_PATH!".
  goto :fail
)

echo.
echo ========================================================================
echo  SUCCESS! Standalone Windows Installer created at:
echo    !WORK_DIR!\!INSTALLER_PATH!
echo ========================================================================
echo.
popd
if "!NO_PAUSE!"=="0" pause
endlocal
exit /b 0

:fail
echo.
echo ========================================================================
echo  BUILD FAILED - Review the error message above.
echo ========================================================================
echo.
popd 2>nul
if "!NO_PAUSE!"=="0" pause
endlocal
exit /b 1
