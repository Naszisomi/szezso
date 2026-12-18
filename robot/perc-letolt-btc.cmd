@echo off
rem 1 perces BTC-gyertyak letoltese 2026-10-01-tol (2026-12-18, a rajzok meresehez) - OKX-kulcs nem kell; a PIN csak a GitHub-feltolteshez
set SZEZSO_ROBOT_DATA=%~dp0data-eles
cd /d "%~dp0.."
node robot\perc-letolt.mjs 2026-10-01 BTC-USD_UM_XPERP-310404,BTC-USDT-SWAP
pause
