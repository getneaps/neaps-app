@echo off
title NEAPS
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org, then open this file again.
  pause
  exit /b 1
)
if not exist "node_modules\.bin\claude.cmd" call npm install
call "node_modules\.bin\claude.cmd" auth status >nul 2>nul
if errorlevel 1 (
  echo Sign in to Claude first. Follow the steps in your browser.
  call "node_modules\.bin\claude.cmd" auth login
)
node bin\neaps.js start --open
if errorlevel 1 pause
