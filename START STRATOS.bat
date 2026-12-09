@echo off
title STRATOS Pro
cd /d "%~dp0"
if not exist node_modules (
  echo Installing (first run only)...
  call npm install
)
echo Starting STRATOS Pro... your browser will open at http://localhost:5199
call npm run dev
