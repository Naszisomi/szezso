@echo off
rem szezso adatgyujto (2026-12-14): kulon ablakban fut, nem kereskedik, kulcsot nem hasznal.
rem A fajlokat a robot\data-eles mappaba irja (of-gy-...), a futo eles robot oranként feltolti oket.
cd /d "%~dp0.."
node robot\adatgyujto.mjs robot\data-eles
pause
