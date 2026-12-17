@echo off
rem Zsofirobot (2026-12-17): a robot\data-zsofi mappaval indul (Soma robotja a data-eles mappaval kulon fut)
set SZEZSO_ROBOT_DATA=%~dp0data-zsofi
if not exist "%SZEZSO_ROBOT_DATA%\config.json" (echo Nincs beallitas: elobb node robot\zsofi-elokeszit.mjs & pause & exit /b 1)
cd /d "%~dp0.."
node robot\run.mjs
pause
