@echo off
title PDF2Word Pro — Dang khoi dong phan mem...
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo Dang dong goi ban chay lan dau...
  call npm.cmd run build
)
start "" cmd /c "timeout /t 2 >nul & (start "" msedge --app=http://localhost:4173 2>nul || start "" chrome --app=http://localhost:4173 2>nul || start "" http://localhost:4173)"
call npx.cmd vite preview --port 4173 --strictPort
