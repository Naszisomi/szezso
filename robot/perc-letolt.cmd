@echo off
rem 1 perces HYPE-gyertyak letoltese az OKX nyilvanos adataibol (2026-12-18) - OKX-kulcs nem kell; a PIN csak a GitHub-feltolteshez
set SZEZSO_ROBOT_DATA=%~dp0data-eles
cd /d "%~dp0.."
node robot\perc-letolt.mjs %1
pause
