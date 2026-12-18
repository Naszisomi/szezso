@echo off
rem a mar letoltott 1 perces gyertyak feltoltese a szezso-allapot taroloba (2026-12-18) - ujratoltes nelkul
set SZEZSO_ROBOT_DATA=%~dp0data-eles
cd /d "%~dp0.."
node robot\perc-feltolt.mjs
pause
