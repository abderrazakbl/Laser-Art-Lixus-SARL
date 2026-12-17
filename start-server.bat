@echo off
rem Double-click to start the site with the admin page enabled.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server.ps1" %*
pause
