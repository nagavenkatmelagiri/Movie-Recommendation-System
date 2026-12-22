# MovieZone ML Recommendation Service (FastAPI)

Standalone FastAPI inference service wrapping a hybrid collaborative + content-based recommender (`model/recommender.py`) that learns from MovieLens ratings.

## Important Notes
- **External dataset:** The ratings are **not** in the repository. Get them with the command under "Dataset" below.
- **AI Recommendation Engine:** `POST /ai-recommend` uses the **word list in `model/moods.py`** (not an LLM), which maps words such as "romantic" or "feel-good" to MovieLens genres. Other meaningful words are looked up in titles; generic ones such as "good" are ignored. It also understands "not scary" and "90s". `matchScore` is the share of the request a movie satisfies (`0..100`); popularity only orders movies that fit about equally well. Movies that do not fit are left out, and if none fit, popular ones are returned with score `0` and labelled "Popular pick". Unrated movies report `averageRating: 0.0`.
- **Startup:** The model loads in the background when the service starts (about 2 seconds from launch, 12 on a tenth of a processor). Until then `/ready` and the recommendation endpoints answer `503` with the header `X-ML-Model-State: loading`, and Django tells users that recommendations are warming up.
- **Memory & Speed:** Ratings and genres are stored as sparse matrices. Measured in Docker with a limit of 512 MB: 241 MB at peak, and under 0.1 seconds for a user with 1,000 ratings. Nothing grows with the square of the number of films. On Windows, OpenBLAS also reserves about 1 GB of virtual memory that it does not use; set `OPENBLAS_NUM_THREADS=1` to avoid that.
- **Network Security:** Only `/health` works without the key, and the interactive documentation is off. Protected endpoints require `X-ML-Service-Key` validated via constant-time `hmac.compare_digest`. Remote service-to-service traffic must use **HTTPS** or a **trusted private network**.

## Dataset
After the installation below:
```powershell
.\venv\Scripts\python.exe fetch_movielens.py      # Linux and macOS: venv/bin/python fetch_movielens.py
```
It downloads the official MovieLens 32M archive (239 MB) from GroupLens, checks it, and writes a selection to `dataset/movielens-32m-selection/` in about half a minute after the download. `--zip FILE` uses an archive you already have. The archive itself is not kept.

| Rule | Value | Why |
|---|---|---|
| Films | at least 200 ratings in the full dataset, with a year in the title | Enough opinions, and still 9,291 films. A limit of 1,000 would leave 4,388 films without better recommendations |
| Users | last rating in 2022 or later, 50 to 500 ratings of those films | Users who stopped earlier never rated new films: with everyone from 1996 on, films from the 2020s were hardly ever recommended |
| Size | users at random (fixed seed) until one million ratings | About the size that ran well on 512 MB before |

The result: **9,291 films** from 1902 to 2023 (267 from the 2020s), **5,201 users** and **1,000,009 ratings**. The counts are also in `selection.json`, and the same archive always gives the same files. A quarter of the films have fewer than 5 ratings in the selection; they show up in the catalog and in mood search more than in personal recommendations. Well-known films without a year in the title, such as "Moonlight", are missing.

MovieLens allows sharing the data only under its own conditions, which `fetch_movielens.py` saves as `README.txt`: no commercial use, and no suggestion that GroupLens endorses the site.

## Install
Use a separate virtual environment. `requirements.txt` holds what the service needs; `requirements-dev.txt` adds the test tools. Versions are pinned.

- **Windows (PowerShell):**
  ```powershell
  cd ml-recommendation
  python -m venv venv
  .\venv\Scripts\python.exe -m pip install -r requirements-dev.txt
  ```
- **Linux / macOS:**
  ```bash
  cd ml-recommendation
  python3 -m venv venv
  venv/bin/python -m pip install -r requirements-dev.txt
  ```

## Configuration & Running Locally
FastAPI loads `ml-recommendation/.env` automatically via `python-dotenv` (`load_dotenv(override=False)`). Copy `.env.example` to `.env` and set a strong `ML_SERVICE_API_KEY`:

- **Windows (PowerShell):**
  ```powershell
  cd ml-recommendation
  Copy-Item .env.example .env
  # Edit .env to set ML_SERVICE_API_KEY
  .\venv\Scripts\python.exe -m uvicorn api.app:app --host 127.0.0.1 --port 8001 --workers 1
  ```
- **Linux / macOS:**
  ```bash
  cd ml-recommendation
  cp .env.example .env
  # Edit .env to set ML_SERVICE_API_KEY
  venv/bin/python -m uvicorn api.app:app --host 127.0.0.1 --port 8001 --workers 1
  ```

`ML_SERVICE_API_KEY` must match the value in `django-backend/.env`. `ML_LOAD_ON_STARTUP=false` delays loading until the first request. `ML_DATASET_DIR` reads the dataset from another folder.

## Endpoints
- `GET /health` — Liveness probe (`200 {"status": "ok"}`, never loads the ML model).
- `GET /ready` *(Protected)* — Readiness probe (`200 {"status": "ready", "model_loaded": true}` `503` with status `loading` while the model loads, or `503` with status `not_ready` if it is not loaded, for example because the dataset is missing).
- `POST /recommend/profile` *(Protected)* — Hybrid recommendations from explicit application-user MovieLens ratings (`{"ratings": [{"movieId": 1, "rating": 5.0}], "top_n": 10}`).
- `GET /recommend/{user_id}` *(Protected, legacy)* — Recommendations for a `userId` of the MovieLens dataset (not used by Django application users).
- `GET /catalog` *(Protected)* — All movies of the model. Django can import its catalog from here (`import_movielens --from-ml-service`).
- `GET /search?q=...&limit=30` *(Protected)* — Title/genre search (`q` length `1..200`, `limit` `1..100`).
- `POST /ai-recommend` *(Protected)* — Movies for a mood (`prompt` length `1..500`, `top_n` `1..50`).

## Smoke Verification
```bash
# 1. Right after starting: 503 with status "loading", then 200 with status "ready"
curl -i http://127.0.0.1:8001/ready -H "X-ML-Service-Key: <YOUR_ML_SERVICE_API_KEY>"

# 2. Request recommendations for a rating profile
curl -X POST http://127.0.0.1:8001/recommend/profile \
  -H "X-ML-Service-Key: <YOUR_ML_SERVICE_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"ratings":[{"movieId":1,"rating":5.0},{"movieId":260,"rating":5.0}],"top_n":5}'
```

## Run Tests
```bash
cd ml-recommendation
venv/bin/python -m pytest -v        # Windows: .\venv\Scripts\python.exe -m pytest -v
```
## Check the Quality
This needs the real dataset, so it is not part of the tests. It takes under a minute and gives the same numbers every time:
```bash
cd ml-recommendation
venv/bin/python -m evaluation.quality_check        # Windows: .\venv\Scripts\python.exe -m evaluation.quality_check
```
It reports precision@10 for personalized recommendations next to simply recommending the most popular films, and how many mood results have a fitting genre (moods are in `evaluation/mood_cases.py`).

Results on 22 December 2026 with the default seed: precision@10 is **0.241** for the recommender and 0.147 for the most popular films. The earlier MovieLens 1M data gave 0.205 and 0.105. Scores of different datasets cannot be compared directly, only each with its own most popular films. The fixed moods average 100% fitting genres; mood search works with genres itself, so that figure shows the mood is honoured, not that people like the films.

## Django Tests
`django-backend/apps/movies/tests_ml_live.py` also runs Django against this service on a small synthetic dataset. It uses this virtual environment, or the Python named in `ML_TEST_PYTHON`.
