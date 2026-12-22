@echo off
chcp 65001 >nul
setlocal
title VolleyRate Yerel Senkronizasyon

set "SCRIPT_DIR=%~dp0"
if not exist "%SCRIPT_DIR%local_sync_server.py" (
  set "SCRIPT_DIR=C:\Users\utkug\.gemini\antigravity\scratch\volleyrate\tools\vblineup_importer\"
)

echo.
echo ============================================================
echo   VolleyRate Tek Tik Yerel Acilis ve Senkronizasyon
echo ============================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
  echo [HATA] Python bulunamadi. Lutfen Python 3.10+ yukleyin.
  pause
  exit /b 1
)

python "%SCRIPT_DIR%update_all.py" %*
set "UPD_CODE=%ERRORLEVEL%"
if "%UPD_CODE%"=="1" (
  echo [UYARI] Guncelleme adiminda hata olustu; mevcut son saglam paketle devam ediliyor.
)

echo.
echo [SENK] Yerel 127.0.0.1 koprusu baslatiliyor ve tarayici aciliyor...
python "%SCRIPT_DIR%local_sync_server.py" --open-browser

echo.
echo [TAMAM] VolleyRate yerel senkronizasyon tamamlandi.
pause
