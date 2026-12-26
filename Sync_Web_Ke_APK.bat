@echo off
setlocal
title Sinkronisasi Dompet Keluarga Web ke Project Android APK
cd /d "%~dp0"

where node >nul 2>&1
if %errorlevel% neq 0 (
  echo [ERROR] Node.js tidak ditemukan di komputer ini.
  pause
  exit /b 1
)

echo Menyalin file terbaru dari ..\keuangan-keluarga-app ke app\src\main\assets\www ...
node "%~dp0scripts\sync-web.js"
if %errorlevel% neq 0 (
  echo [GAGAL] Sinkronisasi gagal.
  pause
  exit /b 1
)

echo.
echo [SELESAI] Project APK Android sudah terisi versi terbaru Dompet Keluarga!
echo Langkah build .apk:
echo   1. Push folder keuangan-keluarga-apk ke GitHub (tab Actions otomatis build .apk), ATAU
echo   2. Buka folder keuangan-keluarga-apk di Android Studio -^> Build -^> Build APK(s).
echo.
pause
