@echo off
chcp 65001 >nul
setlocal
title VolleyRate Gunceleyici

set "SCRIPT_DIR=%~dp0"
if not exist "%SCRIPT_DIR%update_all.py" (
  set "SCRIPT_DIR=C:\Users\utkug\.gemini\antigravity\scratch\volleyrate\tools\vblineup_importer\"
)

echo.
echo ============================================================
echo   VolleyRate Artimli Guncelleyici (volleyrate-bundle.json)
echo ============================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
  echo [HATA] Python bulunamadi. Lutfen Python 3.10+ yukleyin.
  pause
  exit /b 1
)

python "%SCRIPT_DIR%update_all.py" --open-folder %*
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if "%EXIT_CODE%"=="0" (
  echo [TAMAM] volleyrate-bundle.json basariyla guncellendi.
  echo         Dosyayi VolleyRate Veri Merkezi'ne surukleyip birakin.
) else if "%EXIT_CODE%"=="2" (
  echo [UYARI] Kismi hatalar olustu; son saglam dosyalar korundu ve paket uretildi.
) else (
  echo [HATA] Guncelleme durduruldu (kod: %EXIT_CODE%). Son saglam dosyalar korundu.
)
echo.
pause
exit /b %EXIT_CODE%
