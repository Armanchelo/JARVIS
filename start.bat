@echo off
rem Arranca JARVIS en esta PC. Para apagarlo, cierra las ventanas "JARVIS API", "JARVIS Voz" y "JARVIS Web".
setlocal
cd /d "%~dp0"

rem Windows deja que dos procesos compartan puerto: no arrancar si ya esta ocupado.
netstat -ano -p TCP | findstr /r /c:"127.0.0.1:8000 .*LISTENING" /c:"127.0.0.1:8080 .*LISTENING" /c:"127.0.0.1:8179 .*LISTENING" >nul
if not errorlevel 1 (
    echo El puerto 8000, 8080 u 8179 ya esta en uso: JARVIS ya esta corriendo, o lo ocupa otro programa.
    pause
    exit /b 1
)

rem El Caddyfile busca los proyectos en HOME/Projects, con diagonales normales.
for %%I in ("%~dp0..\..") do set "HOME=%%~fI"
set "HOME=%HOME:\=/%"

start "JARVIS API" /d "%~dp0api" cmd /k ..\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
if exist "%USERPROFILE%\.local\share\jarvis-speech\voice.mtv" start "JARVIS Voz" /d "%~dp0api" cmd /k "%USERPROFILE%\.local\share\jarvis-speech\.venv\Scripts\python.exe" speak.py
start "JARVIS Web" cmd /k caddy run --config Caddyfile --adapter caddyfile

"%ProgramFiles%\Tailscale\tailscale.exe" serve --bg 8080
if errorlevel 1 pause
