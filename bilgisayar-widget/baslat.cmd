@echo off
rem Yapilacaklar widget'ini acar. Once zip dosyasini bir klasore cikar, sonra buna cift tikla.
if not exist "%~dp0yapilacaklar-widget.ps1" (
  echo yapilacaklar-widget.ps1 bulunamadi. Once zip dosyasini bir klasore cikar.
  pause
  exit /b 1
)
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0yapilacaklar-widget.ps1"
