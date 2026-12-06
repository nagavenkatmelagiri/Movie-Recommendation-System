# MovieZone ML Recommendation Service (FastAPI)

Standalone FastAPI inference service wrapping the MovieLens 1M hybrid collaborative + content-based recommender (`model/recommender.py`).

## Important Notes
- **External Dataset:** The MovieLens 1M dataset is **not** included in review ZIPs. Follow the provisioning steps below before running real-model inference.
- **AI Recommendation Engine:** `POST /ai-recommend` uses **TF-IDF cosine similarity + rating-count popularity** (not an LLM). `matchScore` is `round(tfidf_cosine_similarity * 100)` (`0..100`, returning `0` when no textual overlap exists), and unrated movies report `averageRating: 0.0`.
- **Memory & Concurrency:** Loading the full 1M-rating dense user-similarity matrix adds **~615 MB RSS** (~772 MB total single-process RSS). Run as a **single Uvicorn worker** (`--workers 1`); multi-worker production deployment is **not** supported until the dense matrix is replaced with sparse/precomputed artifacts.
- **Network Security:** Protected endpoints require `X-ML-Service-Key` validated via constant-time `hmac.compare_digest`. Remote service-to-service traffic must use **HTTPS** or a **trusted private network**.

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

## Configuration & Running Locally
FastAPI loads `ml-recommendation/.env` automatically via `python-dotenv` (`load_dotenv(override=False)`). Copy `.env.example` to `.env` and set a strong `ML_SERVICE_API_KEY`:

- **Windows (PowerShell):**
  ```powershell
  cd ml-recommendation
  Copy-Item .env.example .env
  # Edit .env to set ML_SERVICE_API_KEY
  uvicorn api.app:app --host 127.0.0.1 --port 8001 --workers 1
  ```
- **Linux / macOS:**
  ```bash
  cd ml-recommendation
  cp .env.example .env
  # Edit .env to set ML_SERVICE_API_KEY
  uvicorn api.app:app --host 127.0.0.1 --port 8001 --workers 1
  ```

## Endpoints
- `GET /health` — Liveness probe (`200 {"status": "ok"}`, never loads the ML model).
- `GET /ready` — Readiness probe (`200 {"status": "ready", "model_loaded": true}` or `503 {"status": "not_ready", "model_loaded": false}`).
- `POST /recommend/profile` *(Protected)* — Hybrid recommendations from explicit application-user MovieLens ratings (`{"ratings": [{"movieId": 1, "rating": 5.0}], "top_n": 10}`).
- `GET /recommend/{user_id}` *(Protected, legacy)* — Legacy MovieLens-1M dataset `userId` lookup (not used by Django application users).
- `GET /search?q=...&limit=30` *(Protected)* — Title/genre search (`q` length `1..200`, `limit` `1..100`).
- `POST /ai-recommend` *(Protected)* — TF-IDF + popularity recommendations (`prompt` length `1..500`, `top_n` `1..50`).

## Smoke Verification (`/ready` 503 -> 200 & Real Inference)
```bash
# 1. Before first inference request (with ML_LOAD_ON_STARTUP=false): returns 503
curl -i http://127.0.0.1:8001/ready

# 2. Run a real profile recommendation request (triggers lazy model load)
curl -X POST http://127.0.0.1:8001/recommend/profile \
  -H "X-ML-Service-Key: <YOUR_ML_SERVICE_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"ratings":[{"movieId":1,"rating":5.0},{"movieId":260,"rating":5.0}],"top_n":5}'

# 3. Confirm readiness transitioned from 503 to 200
curl -i http://127.0.0.1:8001/ready
```

## Run Tests
```bash
cd ml-recommendation
pytest -v
```
