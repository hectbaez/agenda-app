@echo off
cd /d "%~dp0"
set AGENDA_MODO=prueba
echo Agenda en MODO PRUEBA (datos en data-prueba\) - http://localhost:3000
start http://localhost:3000
node server.js
pause
