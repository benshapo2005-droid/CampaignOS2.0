@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-SimulationOSDemo.ps1"
exit /b %ERRORLEVEL%
