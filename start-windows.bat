@echo off
title Claude Usage Dashboard
cd /d "%~dp0"
where py >nul 2>nul && (py -3 start.py %* & goto end)
where python >nul 2>nul && (python start.py %* & goto end)
echo.
echo   Python is missing. Get it free at https://www.python.org/downloads/
echo   Tick "Add python.exe to PATH" while installing, then double-click this file again.
:end
if errorlevel 1 pause
