@echo off
rem szezso ELES robot (2026-12-13): a robot\data-eles mappaval indul (a demo robot\data mappaja kulon marad)
set SZEZSO_ROBOT_DATA=%~dp0data-eles
if not exist "%SZEZSO_ROBOT_DATA%\config.json" (echo Nincs eles beallitas: elobb node robot\eles-elokeszit.mjs & pause & exit /b 1)
cd /d "%~dp0.."
node robot\run.mjs
pause
