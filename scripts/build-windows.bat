@echo off
setlocal enabledelayedexpansion
title RJSP Medial Player - Development Build Script

set "NO_PAUSE=0"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"

echo ========================================================
echo  RJSP Medial Player - Windows Desktop Build Kit
echo  Made by: (RJSP) Rodney Jan S. Parian
echo ========================================================
echo.

set "SCRIPT_DIR=%~dp0"
if exist "!SCRIPT_DIR!version.json" (
  pushd "!SCRIPT_DIR!" || goto :fail
) else if exist "!SCRIPT_DIR!..\version.json" (
  pushd "!SCRIPT_DIR!.." || goto :fail
) else (
  echo [ERROR] Could not locate version.json.
  goto :fail
)

echo [1/4] Installing project dependencies...
call npm install
if errorlevel 1 goto :fail

echo [2/4] Building shared React UI bundle ^(dist/^)...
call npm run build
if errorlevel 1 goto :fail

echo [3/4] Generating multi-resolution 3D Windows icon ^(.ico / .png^)...
call npm install --no-save sharp electron electron-builder
if errorlevel 1 goto :fail
node scripts/generate-icons.mjs
if errorlevel 1 goto :fail

echo [4/4] Packaging standalone Windows installer ^(.exe^)...
call npx electron-builder --win nsis --x64 --config electron-builder.yml
if errorlevel 1 goto :fail

echo.
echo Build complete! Check the release\ folder for your Windows .exe installer.
popd
if "!NO_PAUSE!"=="0" pause
endlocal
exit /b 0

:fail
echo.
echo Build failed. Review the output above.
popd 2>nul
if "!NO_PAUSE!"=="0" pause
endlocal
exit /b 1
