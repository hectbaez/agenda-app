@echo off
cd /d "%~dp0"
echo Abriendo la agenda en http://localhost:3000 ...
start http://localhost:3000
node server.js
pause
