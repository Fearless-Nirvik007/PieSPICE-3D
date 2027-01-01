@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
if not exist "dist\PieSPICE-3D.html" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -m core.workspace
) else (
  python -m core.workspace
)
if not errorlevel 1 exit /b 0
:failed
echo Could not start PieSPICE 3D. See Development setup in README.md.
pause
exit /b 1
