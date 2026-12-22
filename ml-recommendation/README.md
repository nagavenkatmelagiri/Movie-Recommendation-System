# MovieZone ML Recommendation Service (FastAPI)

Standalone FastAPI inference service wrapping the MovieLens 1M hybrid collaborative + content-based recommender (`model/recommender.py`).

## Important Notes
- **External Dataset:** The MovieLens 1M dataset is **not** included in review ZIPs. Follow the provisioning steps below before running real-model inference.
- **AI Recommendation Engine:** `POST /ai-recommend` uses the **word list in `model/moods.py`** (not an LLM), which maps words such as "romantic" or "feel-good" to MovieLens genres. Other meaningful words are looked up in titles; generic ones such as "good" are ignored. It also understands "not scary" and "90s". `matchScore` is the share of the request a movie satisfies (`0..100`); popularity only orders movies that fit about equally well. Movies that do not fit are left out, and if none fit, popular ones are returned with score `0` and labelled "Popular pick". Unrated movies report `averageRating: 0.0`.
- **Startup:** The model loads in the background when the service starts (about 3 seconds from launch). Until then `/ready` and the recommendation endpoints answer `503` with the header `X-ML-Model-State: loading`, and Django tells users that recommendations are warming up.
- **Memory & Speed:** Ratings and genres are stored as sparse matrices. Measured on Windows with the full dataset: about 170 MB resident after loading, 230 MB at peak, and under 0.1 seconds for a user with 1,000 ratings. On Windows, OpenBLAS also reserves about 1 GB of virtual memory that it does not use; set `OPENBLAS_NUM_THREADS=1` to avoid that.
- **Network Security:** Only `/health` works without the key, and the interactive documentation is off. Protected endpoints require `X-ML-Service-Key` validated via constant-time `hmac.compare_digest`. Remote service-to-service traffic must use **HTTPS** or a **trusted private network**.

## Dataset Provisioning (MovieLens 1M)
1. **Official Source:** Download MovieLens 1M (`ml-1m.zip`) from GroupLens:
   `https://files.grouplens.org/datasets/movielens/ml-1m.zip`
2. **Exact Required Directory:**
   `ml-recommendation/dataset/ml-1m/`
3. **Required Files:**
   - `ml-recommendation/dataset/ml-1m/movies.dat`
   - `ml-recommendation/dataset/ml-1m/ratings.dat`
4. **Extract & Verify:**
   - **Windows (PowerShell):**
     ```powershell
     Expand-Archive -Path .\ml-1m.zip -DestinationPath .\ml-recommendation\dataset\
     Test-Path .\ml-recommendation\dataset\ml-1m\movies.dat
     Test-Path .\ml-recommendation\dataset\ml-1m\ratings.dat
     ```
   - **Linux / macOS:**
     ```bash
     unzip ml-1m.zip -d ml-recommendation/dataset/
     ls -lh ml-recommendation/dataset/ml-1m/movies.dat ml-recommendation/dataset/ml-1m/ratings.dat
     ```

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
- `GET /recommend/{user_id}` *(Protected, legacy)* — Legacy MovieLens-1M dataset `userId` lookup (not used by Django application users).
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

Results on 22 December 2026 with the default seed: precision@10 is **0.205** for the recommender and 0.105 for the most popular films. The fixed moods average 100% fitting genres; the earlier text matching averaged 43%. Mood search works with genres itself, so that figure shows the mood is honoured, not that people like the films.

## Django Tests
`django-backend/apps/movies/tests_ml_live.py` also runs Django against this service on a small synthetic dataset. It uses this virtual environment, or the Python named in `ML_TEST_PYTHON`.
