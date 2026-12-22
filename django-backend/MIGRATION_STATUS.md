## PHASE 1 - FOUNDATION

[DONE] Django project
[DONE] DRF
[DONE] PostgreSQL configuration (Using separate DB: `movie_recommendation_django`)
[DONE] CORS
[DONE] JWT foundation
[DONE] Custom User foundation (internal PK remains `user_id` to preserve API compatibility)
[DONE] Health endpoint
[DONE] Security defaults fixed (SECRET_KEY, DEBUG, ALLOWED_HOSTS)
[DONE] SQLite fallback removed

## PHASE 2 - DOMAIN MODELS & CORRECTIONS (2.1 / 2.2)

[DONE] Movie model (Future ML/TMDB fields prepared: `movielens_id`, `tmdb_id`, `poster_url` CharField for relative paths, `overview`; nullable `genre` matching Spring)
[DONE] Rating model (Enforced one-rating-per-user-per-movie unique constraint and `1 <= score <= 5` DB check constraint)
[DONE] Watchlist model (Enforced unique constraint, `WatchlistStatus` TextChoices + `watchlist_valid_status` DB check constraint)
[DONE] Follow model (Enforced unique follow and prevent self-follow DB constraints)
[DONE] ChatMessage model (Preserved denormalized nullable strings and chat history via `SET_NULL` on `sender`/`receiver`/`shared_movie`)
[DONE] Account security & normalization (Prevented registration role escalation, constrained `User.role` to `USER`/`ADMIN`, added case-insensitive email uniqueness, added `get_by_natural_key` mixed-case login, enforced `AUTH_PASSWORD_VALIDATORS`, and handled concurrent duplicate `IntegrityError` safely)
[DONE] API_CONTRACT.md corrected against Spring Boot controllers, DTOs, and SecurityConfig.java (with Phase 3 compatibility decisions documented)
[DONE] Tests passing against PostgreSQL.

## PHASE 3 - AUTHENTICATION IMPLEMENTATION

[DONE] Spring-compatible `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me` (and `/api/auth/...` routes without `APPEND_SLASH` redirect issues)
[DONE] SimpleJWT policy configured (15m access, 7d refresh, rotation + `token_blacklist` enabled & migrated)
[DONE] Custom `LoginSerializer` matching Spring `AuthResponse` (`token`, `tokenType`, `userId`, `name`, `email`, `role`, `refreshToken`)
[DONE] `UserProfileSerializer` for `/auth/me` (safe camelCase fields only, no password/staff fields)
[DONE] Reusable `IsAuthenticated` and `IsAdminRole` (DB-role-checked) permission classes
[DONE] Scoped rate limiting on login (`10/minute`) and registration (`5/minute`)
[DONE] `UserManager.create_superuser()` enforces `is_staff=True`, `is_superuser=True`, `role=ADMIN`

## PHASE 4 - MOVIE API IMPLEMENTATION

[DONE] Movie listing, details (`GET /movies/{id}`), search (`GET /movies/search`), trending (`GET /movies/trending`), and average rating (`GET /movies/{id}/average-rating`)
[DONE] Single-query DB rating aggregation (`Coalesce(Avg(...), 0.0)`, `Count(...)`) with zero N+1 queries
[DONE] Bare JSON array default for React compatibility + explicit optional `?page=` / `?pageSize=` pagination (max 100)
[DONE] Admin movie creation (`POST /admin/movies`, `POST /movies`) and deletion (`DELETE /admin/movies/{id}`) protected by `IsAuthenticated` + `IsAdminRole`

## PHASE 5 - RATINGS & WATCHLIST API IMPLEMENTATION

[DONE] Rating endpoints (`POST/GET /ratings`, `GET /ratings/history/{userId}`, `GET /ratings/friends/{userId}`, `GET /ratings/user/{userId}/movie/{movieId}`)
[DONE] Watchlist endpoints (`POST/PUT /watchlist`, `GET /watchlist/{userId}`, `GET /watchlist/{userId}/status/{status}`, `POST/DELETE /watchlist/{userId}/{movieId}`)
[DONE] Strict JWT ownership enforcement (`request.user`), atomic upserts, strict nested `movieId` / `userRating` validation, non-destructive quick-add, and zero-N+1 `select_related` + aggregate queries

## PHASE 6 - SOCIAL, CHAT & ADMIN API IMPLEMENTATION

[DONE] Social / Follow endpoints (`POST/DELETE /follow/{followerId}/{followingId}`, `GET /follow/{userId}`, `GET /follow/friends/{userId}`, `GET /follow/followers/{userId}`, `GET /follow/is-following/{followerId}/{followingId}`)
[DONE] Safe authenticated user directory (`GET /users` and `GET /api/users/` excluding inactive accounts and credential fields; privacy/pagination/rate-limiting trade-offs documented in `API_CONTRACT.md`)
[DONE] Direct Chat REST endpoints (`POST /messages`, `GET /messages/{user1}/{user2}`, `GET /messages/user/{userId}`) with movie-sharing snapshots and `SET_NULL` history preservation
[DONE] Admin Dashboard & User Management endpoints (`GET /admin/stats`, `GET /admin/users`, `GET /admin/users/{userId}`, `PUT /admin/users/{userId}/role`, `DELETE /admin/users/{userId}`) with `IsAdminRole`, atomic `select_for_update` last-admin safeguards, in-transaction actor revalidation, operational boundary docs, and 20x PostgreSQL concurrency repeatability verification

## PHASE 7 - FASTAPI & MACHINE LEARNING SERVICE INTEGRATION

[DONE] ML integration (FastAPI `ml-recommendation` service hardened with lazy singleton model loading, `/health` & `/ready` probes, constant-time `X-ML-Service-Key` internal auth, input/output Pydantic validation, and `TestClient` suite; Django `apps/movies/ml_client.py` + `ml_views.py` proxy routes `/ml/{userId}`, `/ml/search`, `/ml/ai-recommend` with JWT ownership, bulk `Movie` enrichment, and `502`/`503`/`504` error mapping)

## PHASE 8 - COMPLETE REACT FRONTEND INTEGRATION

[DONE] React integration (Centralized `apiConfig.js` + `authStorage.js` session-scoped JWT storage, single-flight `401` refresh rotation, service modules for Auth/Movies/Ratings/Watchlist/Social/Chat/Admin/ML, removed Spring `8080` and `/users/email/` dependencies, removed hardcoded admin email bypass and fake guest token, verified live React -> Django -> FastAPI E2E)

## AUDIT FIXES (December 2026)

[DONE] A3 Privacy: watchlist notes returned only to their owner (not to followers or admins); private notes and public reviews are separate inputs and are saved separately; `/users`, `/follow/friends`, `/follow/followers` and friends' ratings return only `userId` and `name` for other people
[DONE] A4 Honest information: unrated movies report `0.0` ("Not rated"); posters and trailers need an exact title and year match, with no fallback trailer; `GET /admin/health` runs real checks; removed "Active now" and invented overviews
[DONE] A5 Data loss and server errors: Quick Add and chat "Save to Watchlist" use the non-destructive endpoint; the movie dialog loads the saved status and notes; buttons for a deleted shared movie are disabled; token refresh for a deleted user returns `401`; NUL characters in movie search return `400`
[DONE] C1 Movie import: `python manage.py import_movielens [--path DIR] [--dry-run]` adds the MovieLens 1M movies, matched on `movielens_id`, without importing MovieLens users or ratings; the admin Add Movie form accepts an optional, unique MovieLens ID; ML settings documented in both `.env.example` files
[DONE] S-13 Message privacy: `GET /admin/users/{userId}` returns `messagesSent` and `messagesReceived` instead of `recentMessages`; no admin endpoint returns message text, shared content or who a user talks to
[DONE] C2 Recommendation speed and memory: the FastAPI service loads its model in the background at startup and uses sparse matrices with unchanged results; while it loads, Django returns `503` with a "warming up" message and the dashboard shows it; ML packages are pinned; `tests_ml_live.py` runs Django and the service together
[DONE] B1 Chat and social: the inbox lists everyone the user exchanged messages with, with unread counts; new messages arrive by polling `GET /messages/user/{id}?afterId=`; a watchlist shared in a message can be read by its receiver without following; "Message" no longer follows; `isFollowing()` returns the real value
[DONE] B2 Search, paging and errors: "The Matrix" finds "Matrix, The (1999)"; `GET /movies` gained `keyword`, `minYear` and `minRating`; the Movies page, admin catalog and chat movie picker load one page at a time from the server; failed requests show an error with a retry
[DONE] B3 Phone layout: no page scrolls sideways at 375 px; below 1080 px the navigation is a keyboard-accessible menu
[DONE] B4 Browser tests: `npm run test:e2e` in react-frontend runs the site in a real browser with a temporary database (see react-frontend/README.md)
[DONE] D Mood search: a documented word list (`ml-recommendation/model/moods.py`) maps moods to MovieLens genres; films that do not fit are left out, and popular picks are labelled as such
[DONE] C3 Quality check: `python -m evaluation.quality_check` in ml-recommendation measures precision@10 and mood search on the real dataset with a fixed seed
[DONE] Chat reactions are saved: new table `message_reactions` (migration `chat.0005`), one reaction per person per message
[DONE] Read status is kept on the server: new table `chat_read_states` (migration `chat.0006`); messages from before the migration count as read
[DONE] Owners can see who has access to their watchlist and stop sharing it: new table `watchlist_share_withdrawals` (migration `watchlist.0003`)
[DONE] E Production: environment-driven settings that refuse unsafe values, HTTPS, HSTS, content security policies, console logging, a token refresh limit, Django Dockerfile with Gunicorn and WhiteNoise, corrected `docker-compose.yml`, `VITE_API_BASE_URL` used in the browser, new README files
[DONE] F Preparation for free hosting: `render.yaml`, `docs/DEPLOYMENT.md`, verified MovieLens download, `ML_SERVICE_SLEEPS` and `VITE_API_SLEEPS` for services that sleep, MovieLens credit on every page; nothing is deployed

## NOT YET MIGRATED

[ ] Dataset changes
[ ] Hugging Face
[ ] Ollama
