@echo off
title BHT pdf to word — Phien ban khong can cai dat
cd /d "%~dp0"
if exist "release\win-unpacked\BHT pdf to word.exe" (
  start "" "release\win-unpacked\BHT pdf to word.exe"
  exit /b
)
if exist "release\BHT-pdf-to-word-Khong-Can-Cai-Dat-Portable-3.0.0.exe" (
  start "" "release\BHT-pdf-to-word-Khong-Can-Cai-Dat-Portable-3.0.0.exe"
  exit /b
)
echo Khong tim thay file EXE.
pause
