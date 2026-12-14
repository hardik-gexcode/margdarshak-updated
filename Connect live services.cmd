@echo off
setlocal
cd /d "%~dp0"
title Connect Margdarshak live services
call npm.cmd run connect:live
if errorlevel 1 echo Some services still need configuration. You can reopen this window later.
pause
