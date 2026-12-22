@echo off
rem Starts MovieZone on this computer, in three windows, and opens it in the browser.
rem It has ports of its own, so other programs on 5173 or 8000 (such as old Docker
rem containers) cannot answer in its place. Close the three windows to stop it.
cd /d "%~dp0"
set "CORS_ALLOWED_ORIGINS=http://localhost:5180"
set "ML_SERVICE_BASE_URL=http://127.0.0.1:8001"
set "VITE_API_BASE_URL=http://127.0.0.1:8180"
start "MovieZone 1 - Recommendations" /d ml-recommendation cmd /k venv\Scripts\python.exe -m uvicorn api.app:app --host 127.0.0.1 --port 8001
start "MovieZone 2 - Django" /d django-backend cmd /k venv\Scripts\python.exe manage.py runserver 127.0.0.1:8180
start "MovieZone 3 - Website" /d react-frontend cmd /k npm run dev -- --port 5180 --strictPort
rem Gets new posters and renews old ones, if add-posters.cmd has saved a TMDB key. Closes by itself.
start "MovieZone - Posters" /min /d django-backend venv\Scripts\python.exe manage.py fetch_posters --if-key
timeout /t 8 /nobreak >nul
start "" http://localhost:5180
