@echo off
rem Asks for your TMDB key, saves it on this computer only, and gets posters and trailers.
rem Close the window or press Ctrl+C to stop. Start it again to continue.
title MovieZone - Add posters
cd /d "%~dp0django-backend"
venv\Scripts\python.exe manage.py add_tmdb_key
echo.
pause
