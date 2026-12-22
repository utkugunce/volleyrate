@echo off
chcp 65001 >nul
setlocal
title VolleyRate Yerel Baslatici

set "SCRIPT_DIR=%~dp0"
if not exist "%SCRIPT_DIR%local_sync_server.py" (
  set "SCRIPT_DIR=C:\Users\utkug\.gemini\antigravity\scratch\volleyrate\tools\vblineup_importer\"
)
set "UI_DIR=%SCRIPT_DIR%..\..\out-local"
set "PORT=18765"

echo.
echo ============================================================
echo   VolleyRate Yerel (127.0.0.1) Zero-Click Baslatici
echo ============================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
  echo [HATA] Python bulunamadi. Lutfen Python 3.10+ yukleyin.
  pause
  exit /b 1
)

if not exist "%UI_DIR%\index.html" (
  echo [DERLEME] Yerel arayuz ilk kez hazirlaniyor...
  python "%SCRIPT_DIR%build_local_ui.py"
  if errorlevel 1 (
    echo [HATA] Yerel arayuz derlenemedi.
    pause
    exit /b 1
  )
)

REM Check if local server is already listening on 127.0.0.1:18765
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:%PORT%/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  echo [SUNUCU] Yerel same-origin sunucu baslatiliyor (http://127.0.0.1:%PORT%/)...
  start "VolleyRate Local Server" /MIN python "%SCRIPT_DIR%local_sync_server.py" --ui-dir "%UI_DIR%" --port %PORT%
  timeout /t 2 /nobreak >nul
) else (
  echo [SUNUCU] Yerel sunucu zaten calisiyor.
)

start "" "http://127.0.0.1:%PORT%/"
exit /b 0
