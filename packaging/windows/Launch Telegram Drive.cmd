@echo off
cd /d "%~dp0"
"%~dp0TelegramDrive.exe" --desktop
if errorlevel 1 pause
