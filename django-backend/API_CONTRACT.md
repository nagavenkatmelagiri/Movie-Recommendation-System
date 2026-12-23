# API Contract & Compatibility Decisions (Spring Boot -> Django)

Verified against the Spring Boot source files in `springboot-backend/movie-recommendation/`.

---

## 1. Endpoints (Spring Boot Reference vs. Django Target)

### 1.1 AuthController (`/auth` and `/api/auth`)
- **POST `/auth/register`** (Spring-compatible) & **POST `/api/auth/register/`** (Django-native)
  - **Auth Required:** No (throttled: `5/minute` per IP via `ScopedRateThrottle`)
  - **Request:**
    ```json
    {
      "name": "John Doe",
      "email": "john@example.com",
      "password": "StrongPassword!2026",
      "role": "USER"
    }
    ```
  - **Behavior:** `name` is trimmed and defaults to `"User"` if missing/blank; `email` is normalized to lowercase (`strip().lower()`); `AUTH_PASSWORD_VALIDATORS` run via `validate_password()`; `role` is ALWAYS forced to `"USER"` (client-supplied `role`, `is_staff`, `is_superuser` are ignored).
  - **Spring-Compatible Response (`/auth/register`):**
    - `200 OK`, `text/plain`: `User registered successfully`
    - `409 Conflict`, JSON: `{"email": ["A user with that email already exists."]}` on duplicate email
    - `400 Bad Request`, JSON: validation errors (missing email/password, weak password)
  - **Django-Native Response (`/api/auth/register/`):**
    - `201 Created`, JSON: `{"email": "john@example.com", "name": "John Doe"}` (no password)
    - `400 Bad Request`, JSON: validation errors (including duplicate email)
- **POST `/auth/login`** & **POST `/api/auth/login/`**
  - **Auth Required:** No (throttled: `10/minute` per IP via `ScopedRateThrottle`)
  - **Request:** `{"email": "john@example.com", "password": "StrongPassword!2026"}`
  - **Behavior:** Uses Django `authenticate()` with `UserManager.get_by_natural_key()` (mixed-case email support), rejects inactive users (`is_active=False`), never uses plaintext fallback, and returns a generic `401 Unauthorized` (`{"detail": "Invalid email or password."}`) for unknown email, wrong password, or inactive user.
  - **Success Response (`200 OK`):**
    ```json
    {
      "token": "<access-jwt>",
      "tokenType": "Bearer",
      "userId": 1,
      "name": "John Doe",
      "email": "john@example.com",
      "role": "USER",
      "refreshToken": "<refresh-jwt>"
    }
    ```
    *(Note: `refreshToken` is an additive Django field; the other 6 fields match Spring `AuthResponse`.)*
- **POST `/auth/refresh`** & **POST `/api/auth/refresh/`**
  - **Auth Required:** No (validates refresh JWT)
  - **Request:** `{"refreshToken": "<refresh-jwt>"}` (compatibility alias `refresh` also accepted)
  - **Success Response (`200 OK`):**
    ```json
    {
      "token": "<new-access-jwt>",
      "tokenType": "Bearer",
      "refreshToken": "<rotated-refresh-jwt>"
    }
    ```
  - **Behavior:** Validates refresh token, rejects expired/blacklisted/access tokens and tokens of deleted or deactivated users (`401`), rotates refresh token (`ROTATE_REFRESH_TOKENS=True`), and blacklists the previous refresh token (`BLACKLIST_AFTER_ROTATION=True`). More than 60 refreshes a minute from one address return `429`.
- **POST `/auth/logout`** & **POST `/api/auth/logout/`**
  - **Auth Required:** Yes (`Authorization: Bearer <access-jwt>`)
  - **Request:** `{"refreshToken": "<refresh-jwt>"}` (alias `refresh` also accepted)
  - **Success Response (`200 OK`):** `{"detail": "Logged out successfully."}`
  - **Behavior:** Verifies token signature, type, expiration, blacklist status, and `user_id` ownership against `request.user.user_id` before blacklisting. Rejects another user's token or a token missing `user_id` with `403 Forbidden` (without blacklisting it), and rejects malformed/expired/already-blacklisted tokens with `400 Bad Request`.
  - **Important Note:** Stateless access tokens remain valid until their 15-minute expiration unless an access-token revocation layer is added.
- **GET `/auth/me`** & **GET `/api/auth/me/`**
  - **Auth Required:** Yes (`Authorization: Bearer <access-jwt>`)
  - **Response (`200 OK`):**
    ```json
    {
      "userId": 1,
      "name": "John Doe",
      "email": "john@example.com",
      "role": "USER"
    }
    ```
  - **Behavior:** Uses `request.user` from JWT authentication; never accepts `userId` from request parameters and never exposes `password`, `is_superuser`, or internal fields.
- **PATCH `/auth/me`** & **PATCH `/api/auth/me/`**
  - **Auth Required:** Yes. **Request:** `{"name": "New Name"}` (required, not blank, at most 255 characters). Other fields are ignored.
  - **Response (`200 OK`):** the profile, as for `GET /auth/me`.
- **GET `/auth/me/activity`** & **GET `/api/auth/me/activity/`**
  - **Auth Required:** Yes. Always about the signed-in person; there is no parameter for someone else.
  - **Response (`200 OK`):** `filmsRated`, `reviews`, `watchlist`, `followers`, `following` (counts); `taste` (`averageRating`, `likedCount`, and `topGenres` as `name` and `count` among films rated 4 or 5), or `null` below `tasteNeeds` ratings; `recentlyRated` (up to 6 movies as in the catalog, with `myScore`) and `favorites` (up to 6 from the watchlist).
- **PUT / DELETE `/auth/me/picture`** & **`/api/auth/me/picture/`**
  - **Auth Required:** Yes. **PUT request:** either `multipart/form-data` with a JPEG, PNG or WebP file in `photo` (at most 2 MB and 2048 pixels a side; the type is read from the content), or `{"avatar": "popcorn"}` with a name from `apps/accounts/pictures.py`. The server keeps only a square JPEG of 320 pixels without metadata. `DELETE` goes back to the initial.
  - **Response (`200 OK`):** the profile, as for `GET /auth/me`. **Errors:** `400`, and `429` after 10 changes in a minute.
- **`picture`** is part of the profile, of every member in `/users`, `/follow/...` and ratings, and of `/admin/users`: `null`, `"avatar:<name>"`, or the address of a photo on this server, such as `"/pictures/<token>.jpg"`.
- **GET `/pictures/{token}.jpg`** — the photo. No sign-in, because an `<img>` can't send a token; the random address is given only to signed-in members and changes with every photo.
- **POST `/auth/password`** & **POST `/api/auth/password/`**
  - **Auth Required:** Yes. **Request:** `{"currentPassword": "...", "newPassword": "..."}`
  - **Response (`200 OK`):** `{"token": "...", "tokenType": "Bearer", "refreshToken": "..."}`. All earlier refresh tokens of this person stop working; earlier access tokens end within 15 minutes.
  - **Errors:** `400` with `currentPassword` or `newPassword` (the rules of registering), `429` after 5 tries in a minute.
- **JWT Policy & Permissions (`config/settings.py`, `apps/accounts/permissions.py`):**
  - Access token lifetime: `15 minutes`; Refresh token lifetime: `7 days`; `AUTH_HEADER_TYPES = ('Bearer',)`; `USER_ID_FIELD = 'user_id'`; `USER_ID_CLAIM = 'user_id'`.
  - Reusable permissions: `IsAuthenticated` and `IsAdminRole` (checks `request.user.is_authenticated`, `request.user.is_active`, and current DB `request.user.role == 'ADMIN'`, never trusting a stale JWT claim or client-supplied role).
- **Sample cURL Commands:**
  ```bash
  # Register
  curl -X POST http://localhost:8000/auth/register -H "Content-Type: application/json" \
    -d '{"name":"John Doe","email":"john@example.com","password":"StrongPassword!2026"}'

  # Login
  curl -X POST http://localhost:8000/auth/login -H "Content-Type: application/json" \
    -d '{"email":"john@example.com","password":"StrongPassword!2026"}'

  # Profile
  curl http://localhost:8000/auth/me -H "Authorization: Bearer <ACCESS_TOKEN>"

  # Refresh
  curl -X POST http://localhost:8000/auth/refresh -H "Content-Type: application/json" \
    -d '{"refreshToken":"<REFRESH_TOKEN>"}'

  # Logout
  curl -X POST http://localhost:8000/auth/logout -H "Authorization: Bearer <ACCESS_TOKEN>" \
    -H "Content-Type: application/json" -d '{"refreshToken":"<REFRESH_TOKEN>"}'
  ```

### 1.2 MovieController (`/movies` and `/api/movies`, plus `/admin/movies`)
- **GET `/movies`** & **GET `/api/movies/`**
  - **Auth Required:** No (public browsing)
  - **Query Parameters:**
    - `q` / `title` / `search` (case-insensitive partial title match, trimmed; "The Matrix" also finds "Matrix, The (1999)", likewise for A and An)
    - `keyword` (like `q`, but also matches the genre)
    - `minYear`, `minRating` (lowest release year and average rating; not a number returns `400 Bad Request`)
    - `genre` (case-insensitive substring match, trimmed; `"all"` ignored)
    - A NUL character in a text parameter returns `400 Bad Request` (also on `/movies/search`).
    - `releaseYear` / `release_year` (integer filter; non-integer returns `400 Bad Request`)
    - `sort` (`RATING_DESC`, `RATING_ASC`, `YEAR_DESC`, `YEAR_ASC`, `TITLE_ASC`, `TITLE_DESC`; default `-release_year, title, movie_id` with deterministic `movie_id` tiebreaker)
    - `page` & `pageSize` / `page_size` (optional explicit pagination; default `20`, max `100`). **When `page` is omitted, returns a bare JSON array `[...]` for React compatibility.** When `page` is provided, returns `{"count", "next", "previous", "results"}`.
  - **Response Item Shape (`MovieSerializer`):**
    ```json
    {
      "movieId": 1,
      "title": "Interstellar",
      "genre": "Sci-Fi",
      "releaseYear": 2014,
      "posterUrl": "/path/to/poster.jpg",
      "overview": "Movie description",
      "movielensId": null,
      "tmdbId": null,
      "trailerKey": null,
      "averageRating": 4.5,
      "ratingCount": 2
    }
    ```
  - **Rating Aggregation:** Computed in a single SQL query using `Coalesce(Avg('ratings__score'), 0.0)` and `Count('ratings')` (no N+1 queries; movies with zero ratings return `averageRating: 0.0`, `ratingCount: 0`). Full `double`/`float` precision is preserved (not rounded to 2 decimals) to match Spring's `RatingService.getAverageRatingForMovie()`.
- **POST `/movies`** & **POST `/admin/movies`** (Spring-compatible: `200 OK`) / **POST `/api/movies/`** & **POST `/api/admin/movies/`** (Django-native: `201 Created`)
  - **Auth Required:** Yes (`Authorization: Bearer <access-jwt>` + `IsAdminRole`, DB `role == 'ADMIN'`). Returns `401` if unauthenticated, `403` if `USER`.
  - **Request:** `{"title": "...", "genre": "...", "releaseYear": 2024, "posterUrl": "...", "overview": "...", "movielensId": null, "tmdbId": null}` (`title` and `releaseYear` 1888–2100 required; `movielensId` is optional, 1–2147483647, and links the movie to the recommender; duplicate `movielensId`/`tmdbId` returns `400 Bad Request`).
  - **Response:** `MovieSerializer` JSON (`200 OK` on `/movies` and `/admin/movies` for Spring compatibility; `201 Created` on `/api/movies/` and `/api/admin/movies/`).
- **DELETE `/admin/movies/{movieId}`** & **DELETE `/api/admin/movies/{movieId}/`**
  - **Auth Required:** Yes (`IsAuthenticated` + `IsAdminRole`).
  - **Response:** `204 No Content` or `404 Not Found`.
  - **Deletion Policy:** Deleting a `Movie` cascades to associated `Rating` and `Watchlist` records (`on_delete=models.CASCADE`), while preserving `ChatMessage` history (`on_delete=models.SET_NULL` on `shared_movie` with denormalized `shared_movie_title`/`genre`/`poster` retained).
- **GET `/movies/{movieId}`** & **GET `/api/movies/{movieId}/`**
  - **Auth Required:** No
  - **Response:** `200 OK` with `MovieSerializer` JSON, or `404 Not Found`.
- **GET `/movies/search?genre=...`** & **GET `/api/movies/search/?genre=...`**
  - **Auth Required:** No
  - **Behavior:** Matches Spring `MovieController.searchByGenre(@RequestParam String genre)` -> `MovieRepository.findByGenre(genre)`. Requires a non-empty `genre` query parameter (`400 Bad Request` if missing or blank) and performs **exact** `genre` equality matching (`genre = <value>`). For case-insensitive partial genre/title/year catalog filtering, use `GET /movies?...`.
- **GET `/movies/trending`** & **GET `/api/movies/trending/`**
  - **Auth Required:** No
  - **Behavior:** Matches Spring `MovieRepository.findTrendingMovies()`: returns only movies with `ratingCount > 0`, ordered by `(-averageRating, -ratingCount, movieId)`.
- **GET `/movies/{movieId}/average-rating`** & **GET `/api/movies/{movieId}/average-rating/`**
  - **Auth Required:** No
  - **Response:** `200 OK` bare numeric `double` with full floating-point precision (e.g. `1.6666666666666667`, or `0.0` if zero ratings), or `404 Not Found` if movie does not exist.
- **Not Yet Implemented (Future ML Phase):** `GET /movies/recommend/{userId}`.
- **Sample cURL Commands:**
  ```bash
  # List / Filter movies (bare array)
  curl "http://localhost:8000/movies?genre=Sci-Fi&releaseYear=2014&sort=RATING_DESC"

  # Movie details & average rating
  curl http://localhost:8000/movies/1
  curl http://localhost:8000/movies/1/average-rating

  # Trending movies
  curl http://localhost:8000/movies/trending

  # Admin create & delete movie
  curl -X POST http://localhost:8000/admin/movies -H "Authorization: Bearer <ADMIN_TOKEN>" \
    -H "Content-Type: application/json" -d '{"title":"Dune","genre":"Sci-Fi","releaseYear":2021}'
  curl -X DELETE http://localhost:8000/admin/movies/1 -H "Authorization: Bearer <ADMIN_TOKEN>"
  ```

### 1.3 RatingController (`/ratings` and `/api/ratings`)
- **POST `/ratings`** & **POST `/api/ratings/`**
  - **Auth Required:** Yes (`Authorization: Bearer <access-jwt>`). Owner is ALWAYS derived from `request.user` (any client-supplied `user` object or `userId` is ignored).
  - **Request:**
    ```json
    {
      "score": 5,
      "reviewText": "Great!",
      "movie": { "movieId": 1 },
      "user": { "userId": 1 }
    }
    ```
    *(Flat `movieId` is also accepted; `score` must be integer `1..5`.)*
  - **Behavior:** Upserts `(request.user, movie)` atomically (`select_for_update()` + `23505` `IntegrityError` safety). Unlike Spring's `RatingService.saveRating()` (which auto-creates movies by title), Django requires `movie` to exist (`404 Not Found` if missing) to prevent unprivileged catalog writes.
  - **Response (`200 OK`):** `{"ratingId": 1, "score": 5, "reviewText": "Great!", "movie": {...}, "user": {"userId": 1, "name": "...", "email": "...", "role": "USER"}}` (no password).
- **GET `/ratings`** & **GET `/api/ratings/`**
  - **Auth Required:** Yes (`ADMIN` sees all ratings; `USER` sees own ratings).
  - **Response:** Bare JSON array of `RatingSerializer` objects.
- **GET `/ratings/history/{userId}`** & **GET `/api/ratings/history/{userId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise; `404` if user missing).
  - **Response:** Bare JSON array of distinct `MovieSerializer` objects rated by `userId` (NOT `Rating` objects), ordered deterministically by most recently rated.
- **GET `/ratings/friends/{userId}`** & **GET `/api/ratings/friends/{userId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise; `404` if user missing).
  - **Response:** Bare JSON array of rating objects for users followed by `userId` (`[]` if none). `user` holds only `userId` and `name`, never `email` or `role`.
- **GET `/ratings/user/{userId}/movie/{movieId}`** & **GET `/api/ratings/user/{userId}/movie/{movieId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise; `404` if user or movie missing).
  - **Response:** `200 OK` with `RatingSerializer` JSON if rated, or **empty `200 OK` response body** (`b""`) if unrated (matching Spring).

### 1.4 WatchlistController (`/watchlist` and `/api/watchlist`)
- **POST `/watchlist`**, **PUT `/watchlist`**, **POST `/api/watchlist/`**, **PUT `/api/watchlist/`**
  - **Auth Required:** Yes. Owner is ALWAYS derived from `request.user` (never trusts client-supplied `userId`).
  - **Request:** `{"movieId": 1, "status": "PLAN_TO_WATCH", "notes": "...", "userRating": 0}`
  - **Behavior:** `status` is trimmed and uppercased (defaults to `PLAN_TO_WATCH` on create, preserves existing on update if omitted/blank; must be in `PLAN_TO_WATCH`, `WATCHING`, `COMPLETED`, `FAVORITE` or `400`). `userRating` `0`/`null` is treated as unrated; `1..5` is valid (`<0` or `>5` returns `400`). Upserts `(request.user, movie)` atomically (`404` if movie missing).
  - **Response (`200 OK`):** `WatchlistDto` (`id`, `userId`, `movieId`, `title`, `genre`, `releaseYear`, `averageRating`, `posterUrl`, `overview`, `trailerKey`, `status`, `notes`, `userRating`, `addedAt`, `updatedAt`) with fallbacks (`averageRating`: `0.0` if unrated, as in the movie catalog, `notes`: `""`, `userRating`: `0`, `status`: `"PLAN_TO_WATCH"`).
- **POST `/watchlist/{userId}/{movieId}`** & **POST `/api/watchlist/{userId}/{movieId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise; `404` if user or movie missing).
  - **Behavior (Intentional Django Improvement):** Uses non-destructive `get_or_create()` (recovering only from `23505` `unique_user_movie_watchlist`). New entries default to `PLAN_TO_WATCH` with empty notes; unlike Spring's `addToWatchlist()` (which overwrote existing entries with `PLAN_TO_WATCH` and `""`), Django preserves existing `status`, `notes`, and `userRating`.
  - **Response (`200 OK`):** `WatchlistEntrySerializer` (`id`, `userId`, `movieId`, `status`, `notes`, `userRating`, `addedAt`, `updatedAt`).
- **DELETE `/watchlist/{userId}/{movieId}`** & **DELETE `/api/watchlist/{userId}/{movieId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise).
  - **Response:** `204 No Content` if deleted, `404 Not Found` if missing.
- **GET `/watchlist/{userId}`** & **GET `/api/watchlist/{userId}/`**
  - **Auth Required:** Yes (owner, `ADMIN`, or a follower of `userId` for `FriendsActivity`; `403` for unrelated users; `404` if user missing). A user who was sent a message with `sharedListType: "WATCHLIST"` by the owner can also read it until the owner withdraws that.
  - **Response:** Bare JSON array of `WatchlistDto` items. **`notes` is private:** the field is present only when the requester owns the watchlist, and is left out for followers and for `ADMIN` (this applies to every endpoint that returns a watchlist entry, including `/admin/users/{userId}`).
- **GET `/watchlist/viewers`** & **GET `/api/watchlist/viewers/`**
  - **Auth Required:** Yes. Who can see the logged-in user's own watchlist: `[{"userId", "name", "shared", "follows"}]`. `shared` means shared in a chat message and not withdrawn; `follows` means the person follows the user.
- **DELETE `/watchlist/viewers/{userId}`** & **DELETE `/api/watchlist/viewers/{userId}/`**
  - **Auth Required:** Yes. Stops sharing the logged-in user's own watchlist with that person. **Response (`200`):** `{"stillHasAccess": false}`; `true` if the person can still see it by following. `404` if it was not shared with them. A later message with `sharedListType: "WATCHLIST"` shares it again.
- **GET `/watchlist/{userId}/status/{status}`** & **GET `/api/watchlist/{userId}/status/{status}/`**
  - **Auth Required:** Same as `GET /watchlist/{userId}`. Trims/uppercases `status` (`400` if invalid).
  - **Response:** Bare JSON array of filtered `WatchlistDto` items.
- **Sample cURL Commands:**
  ```bash
  # Rate a movie
  curl -X POST http://localhost:8000/ratings -H "Authorization: Bearer <TOKEN>" \
    -H "Content-Type: application/json" -d '{"movie":{"movieId":1},"score":5,"reviewText":"Awesome"}'

  # Save / update watchlist
  curl -X POST http://localhost:8000/watchlist -H "Authorization: Bearer <TOKEN>" \
    -H "Content-Type: application/json" -d '{"movieId":1,"status":"WATCHING","notes":"Halfway"}'

  # Get watchlist & delete entry
  curl http://localhost:8000/watchlist/1 -H "Authorization: Bearer <TOKEN>"
  curl -X DELETE http://localhost:8000/watchlist/1/1 -H "Authorization: Bearer <TOKEN>"
  ```

### 1.5 FollowController (`/follow` and `/api/follow`)
- **POST `/follow/{followerId}/{followingId}`** & **POST `/api/follow/{followerId}/{followingId}/`**
  - **Auth Required:** Yes. `followerId` MUST equal `request.user.user_id` (`403 Forbidden` otherwise, even for ADMIN). Self-follow returns `400 Bad Request`; missing `followingId` returns `404 Not Found`. Idempotent (`get_or_create` with `23505` recovery).
  - **Response (`200 OK`):** `{"id": 1, "followerId": 1, "followingId": 2}`.
- **DELETE `/follow/{followerId}/{followingId}`** & **DELETE `/api/follow/{followerId}/{followingId}/`**
  - **Auth Required:** Yes. `followerId` MUST equal `request.user.user_id` (`403` otherwise).
  - **Response:** `204 No Content` if deleted, `404 Not Found` if relationship does not exist.
- **GET `/follow/{userId}`** & **GET `/api/follow/{userId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise).
  - **Response:** Bare JSON array of `FollowSerializer` (`id`, `followerId`, `followingId`).
- **GET `/follow/friends/{userId}`** & **GET `/follow/followers/{userId}`** (and `/api/follow/...`)
  - **Auth Required:** Yes (`userId == request.user.user_id` or `ADMIN`; `403` otherwise).
  - **Response:** Bare JSON array of `PublicUserSerializer` (`userId`, `name` only).
- **GET `/follow/is-following/{followerId}/{followingId}`**
  - **Auth Required:** Yes (`followerId == request.user.user_id` or `ADMIN`; `403` otherwise).
  - **Response:** Bare JSON boolean (`true` / `false`).

### 1.6 ChatMessageController (`/messages` and `/api/messages`)
*(REST-only; WebSockets/Django Channels/real-time messaging are intentionally out of scope for Phase 6.)*
- **POST `/messages`** & **POST `/api/messages/`**
  - **Auth Required:** Yes. Sender is ALWAYS `request.user` (any client-supplied `senderId` / `senderName` is ignored).
  - **Request:** `{"receiverId": 2, "message": "...", "sharedMovieId": 1, "sharedListType": null}` (`receiverId` required positive int -> `404` if missing; `sharedMovieId` optional positive int -> `404` if missing; requires at least one of `message`, `sharedMovieId`, or `sharedListType`).
  - **Response (`200 OK`):** `{"id", "senderId", "senderName", "receiverId", "receiverName", "message", "sharedMovieId", "sharedMovieTitle", "sharedMovieGenre", "sharedMoviePoster", "sharedListType", "createdAt"}`.
- **GET `/messages/{user1}/{user2}`** & **GET `/api/messages/{user1}/{user2}/`**
  - **Auth Required:** Yes (`request.user.user_id in {user1, user2}`; `403` for third parties).
  - **Response:** Bare JSON array ordered deterministically by `(createdAt ASC, id ASC)`.
- **GET `/messages/user/{userId}`** & **GET `/api/messages/user/{userId}/`**
  - **Auth Required:** Yes (`userId == request.user.user_id`; `403` otherwise).
  - **Response:** Bare JSON array ordered by `(createdAt DESC, id DESC)`. Optional `?afterId=<messageId>` returns only messages with a higher ID (`400` if it is not a non-negative integer); the chat page polls with it.
- **PUT / DELETE `/messages/{messageId}/reaction`** & **`/api/messages/...`**
  - **Auth Required:** Yes. Only the sender and the receiver of the message; anyone else gets `404`.
  - **PUT request:** `{"emoji": "🔥"}`, one of the emojis in `apps/chat/emojis.py`, the same as in the website's picker (`400` otherwise). Each person has at most one reaction per message, so this replaces an earlier one. **Response (`200`):** `{"messageId", "userId", "emoji"}`. **DELETE** removes one's own reaction (`204`, also if there is none).
- **GET `/messages/state`** & **GET `/api/messages/state/`**
  - **Auth Required:** Yes. What can change about messages that were already loaded, for the logged-in user's own conversations: `{"reactions": [{"messageId", "userId", "emoji"}], "readUpTo": {"<contactId>": <messageId>}, "withdrawnShares": [{"ownerId", "viewerId", "messageId"}]}`. `withdrawnShares` says up to which message a shared watchlist link no longer works; only the owner and the viewer get it. `readUpTo` is the last message from each contact that the logged-in user has read. The chat page polls it.
- **POST `/messages/{messageId}/read`** & **POST `/api/messages/{messageId}/read/`**
  - **Auth Required:** Yes. Only the receiver of the message; anyone else gets `404`. Marks it and earlier messages from the same sender as read (`204`). The sender is not told.
- **Sample cURL Commands:**
  ```bash
  # Follow & check friends
  curl -X POST http://localhost:8000/follow/1/2 -H "Authorization: Bearer <TOKEN>"
  curl http://localhost:8000/follow/friends/1 -H "Authorization: Bearer <TOKEN>"

  # Send message & read conversation
  curl -X POST http://localhost:8000/messages -H "Authorization: Bearer <TOKEN>" \
    -H "Content-Type: application/json" -d '{"receiverId":2,"message":"Watch this!","sharedMovieId":1}'
  curl http://localhost:8000/messages/1/2 -H "Authorization: Bearer <TOKEN>"
  ```

### 1.7 RecommendationController (`/ml` and `/api/ml`) *(Implemented in Phase 7 / Hardened in Phase 7.1)*
- **Internal Service Boundary & Security:**
  - Django authenticates users via JWT (`IsAuthenticated`), enforces ownership, derives real user rating histories from PostgreSQL (`Rating` joined to `Movie.movielens_id`), calls FastAPI (`ML_SERVICE_BASE_URL`) with header `X-ML-Service-Key: <ML_SERVICE_API_KEY>` and timeout `ML_SERVICE_TIMEOUT_SECONDS` (default `5.0s`), validates upstream JSON, and bulk-resolves returned MovieLens `movieId` values **strictly** against `Movie.movielens_id` (never falling back to Django PK `movie_id`), discarding unknown/deleted IDs.
  - Remote service-to-service traffic between Django and FastAPI must use **HTTPS** or a **trusted private network**.
  - FastAPI (`ml-recommendation/api/app.py`) exposes `GET /health` (liveness, the only endpoint without the key) and key-protected `GET /ready` (`200` when model loaded, `503` when not loaded, with `X-ML-Model-State: loading` while it is loading), `POST /recommend/profile`, `GET /recommend/{user_id}` (a user ID of the MovieLens dataset), `GET /catalog` (all movies of the model), `GET /search?q=...&limit=30`, `POST /ai-recommend` (using constant-time `hmac.compare_digest` on `X-ML-Service-Key`, lazy singleton loading of the dataset in `model/recommender.py`).
- **GET `/ml/{userId}`** & **GET `/api/ml/{userId}/`**
  - **Auth Required:** Yes (`IsAuthenticated`; `userId == request.user.user_id` or `ADMIN`; `403` otherwise; `400` if `userId <= 0`).
  - **Behavior:** Reads the target user's real PostgreSQL `Rating` rows with non-null `Movie.movielens_id`. If the user has no MovieLens-linked ratings, returns `200 []` immediately without guessing a MovieLens dataset user ID. Otherwise proxies to FastAPI `POST /recommend/profile` with `{"ratings": [{"movieId": movielens_id, "rating": score}], "top_n": 10}` and returns a bare JSON array of enriched Django movie objects.
- **GET `/ml/search?query=...&limit=30`** & **GET `/api/ml/search/`**
  - **Auth Required:** Yes (`IsAuthenticated`). Validates `query` (`1..200` non-blank chars) and `limit` (`1..100`, default `30`).
  - **Proxies To:** FastAPI `GET /search?q=...&limit=...`. Returns bare JSON array of enriched Django movie objects.
- **POST `/ml/ai-recommend`** & **POST `/api/ml/ai-recommend/`**
  - **Auth Required:** Yes (`IsAuthenticated`). Derives user identity from JWT (ignores client `userId`). Validates `prompt` (`1..500` non-blank chars) and `top_n` (`1..50`, default `8`, rejects booleans).
  - **Proxies To:** FastAPI `POST /ai-recommend` (a word list that maps moods to genres, plus title words; not an LLM). `matchScore` is the share of the request that the movie satisfies, in percent. Movies that satisfy none of it are left out, so there can be fewer than `top_n`. If nothing matches, popular movies are returned with `matchScore` `0` and a rationale starting with "Popular pick". Also unrated movies have `averageRating: 0.0`. Returns bare JSON array of enriched movie objects preserving `matchScore` and `rationale`.
- **Error Mapping:** Missing config or FastAPI unavailable/5xx -> `503` (while the model is loading, `detail` says recommendations are warming up and `Retry-After` is set); upstream timeout -> `504`; invalid JSON, invalid ML schema, or upstream 4xx -> `502`; invalid user input -> `400`; unauthenticated/forbidden -> `401`/`403`. Never exposes `ML_SERVICE_API_KEY`, internal URLs, or filesystem paths.
- **Sample cURL Commands:**
  ```bash
  curl http://localhost:8000/ml/1 -H "Authorization: Bearer <TOKEN>"
  curl "http://localhost:8000/ml/search?query=Sci-Fi&limit=10" -H "Authorization: Bearer <TOKEN>"
  curl -X POST http://localhost:8000/ml/ai-recommend -H "Authorization: Bearer <TOKEN>" \
    -H "Content-Type: application/json" -d '{"prompt":"mind-bending sci-fi thriller","top_n":8}'
  ```

### 1.8 UserController (`/users` and `/api/users`)
- **GET `/users`** & **GET `/api/users/`** *(Implemented in Phase 6.1)*
  - **Auth Required:** Yes (`IsAuthenticated`, JWT Bearer token required; `401` if unauthenticated).
  - **Behavior:** Returns active users (`is_active=True`) ordered deterministically by `user_id` as a bare JSON array using `PublicUserSerializer` (`userId`, `name` and `picture` only). Email addresses and roles are available only to the user themselves (`GET /auth/me`) and to admins (`GET /admin/users`).
  - **Privacy & Deployment Considerations (F4):**
    - `GET /users` requires authentication (`401` for anonymous requests). Any signed-in user can list the names of active users; the endpoint is unpaginated.
    - **Future deployment considerations:** Add pagination, per-user rate limiting, and abuse monitoring before public production exposure.
  - **Frontend Integration Note (Phase 8):** `react-frontend/src/components/FriendsActivity/FriendsActivity.jsx` currently calls `GET /users` using ordinary `axios` without attaching the JWT header; Phase 8 must migrate this call to the authenticated API client.
- **POST `/users`** — Intentionally **NOT implemented** in Django (insecure unhashed password user creation in Spring; public registration uses `POST /auth/register`).
- **GET `/users/email/{email}`** — Intentionally **NOT implemented** in Django (insecure public email lookup in Spring). `react-frontend/src/App.jsx` currently has a `/users/email/{email}` fallback; Phase 8 must replace it with the authenticated `GET /auth/me` endpoint.

### 1.9 AdminController (`/admin` and `/api/admin`)
*(All `/admin/...` endpoints in Django require `IsAuthenticated` + `IsAdminRole` — DB `role == 'ADMIN'`; `401` if unauthenticated, `403` if `USER`.)*
- **GET `/admin/users`** & **GET `/api/admin/users/`** -> Bare JSON array of `AdminUserSummaryDto` (`userId`, `name`, `email`, `role`, `ratingsCount`, `averageRatingGiven`, `watchlistCount`, `followingCount`), ordered by `userId`, computed via DB subqueries (no `password`).
- **GET `/admin/users/{userId}`** & **GET `/api/admin/users/{userId}/`** -> `AdminUserDetailDto` (`user`, `ratings`, `watchlist`, `followedFriends`, `messagesSent`, `messagesReceived`, `totalRatings`, `averageRating`); `404` if missing; no `password`; `watchlist` items omit the private `notes`; messages are counts only, never their content or the other person.
- **GET `/admin/stats`** & **GET `/api/admin/stats/`** -> `AdminStatsDto` (`totalUsers`, `totalMovies`, `totalRatings`, `totalWatchlistEntries`, `totalMessages`, `systemAverageRating`, `genreDistribution`).
- **GET `/admin/health`** & **GET `/api/admin/health/`** -> Live checks, run on each request: `{"checkedAt", "api": {"status": "ok", "version"}, "database": {"status": "ok" | "unreachable", "engine", "version"}, "mlService": {"status": "ready" | "model_loading" | "model_not_loaded" | "unreachable" | "not_configured" | "unknown"}}`. Never returns the ML address or key.
- **PUT `/admin/users/{userId}/role`** & **PUT `/api/admin/users/{userId}/role/`** -> Request JSON body `{"role": "USER" | "ADMIN"}`. Rejects invalid roles (`400`) and prevents demoting the last active `ADMIN` (`400`). Returns safe `UserProfileSerializer` (`200 OK`).
- **DELETE `/admin/users/{userId}/picture`** & **DELETE `/api/admin/users/{userId}/picture/`** -> Removes someone's picture; returns `UserProfileSerializer` (`200 OK`). Admins can't choose a picture for others.
- **DELETE `/admin/users/{userId}`** & **DELETE `/api/admin/users/{userId}/`** -> Prevents deleting the last active `ADMIN` (`400`). Deleting a user cascades `Rating`, `Watchlist`, and `Follow` records while preserving `ChatMessage` history (`SET_NULL` on `sender`/`receiver` with `senderName`/`receiverName` snapshots). Returns `204 No Content` (`404` if missing).
- **POST `/admin/movies`** & **DELETE `/admin/movies/{movieId}`** -> Implemented in Phase 4 (`IsAuthenticated` + `IsAdminRole`).
- **Operational Safeguard Boundary (F5):**
  - The last-active-admin invariant (locking all active `ADMIN` rows with `SELECT ... FOR UPDATE` in ascending `user_id` order, revalidating the requesting actor inside `transaction.atomic()`, and rejecting demotion/deletion when `len(active_admins) <= 1`) is enforced at the **guarded Django Admin API transaction layer**.
  - Direct SQL queries, Django shell (`manage.py shell`) operations, Django Admin site edits outside the API, or unguarded management scripts bypass this application-level protection.
  - All production administrator role changes and user deletions **must** go through the guarded Admin API or an explicitly audited operational procedure (a database-level trigger is intentionally not added without a separate design review).
- **Sample cURL Commands:**
  ```bash
  curl http://localhost:8000/admin/stats -H "Authorization: Bearer <ADMIN_TOKEN>"
  curl http://localhost:8000/admin/users -H "Authorization: Bearer <ADMIN_TOKEN>"
  curl -X PUT http://localhost:8000/admin/users/2/role -H "Authorization: Bearer <ADMIN_TOKEN>" \
    -H "Content-Type: application/json" -d '{"role":"ADMIN"}'
  curl -X DELETE http://localhost:8000/admin/users/2 -H "Authorization: Bearer <ADMIN_TOKEN>"
  ```

### 1.10 User / Movie Deletion & Foreign-Key Differences
- Spring stores raw `Long` IDs on `Watchlist`, `Follow`, and `ChatMessage` with no DB foreign keys or `ON DELETE` rules.
- Django enforces `ForeignKey` constraints: `CASCADE` on `Rating`, `Watchlist`, and `Follow`; `SET_NULL` on `ChatMessage.sender`, `ChatMessage.receiver`, and `ChatMessage.shared_movie` to preserve chat history.

---

## 2. Spring `SecurityConfig.java` Audit & Behaviors NOT to Port

From `SecurityConfig.java`:
- **Spring Authorization Rules:**
  - `GET /users` and `POST /users`: `.authenticated()` (via HTTP Basic)
  - `.anyRequest().permitAll()` — **all other endpoints**, including `/admin/**`, `/ratings/**`, `/watchlist/**`, `/follow/**`, `/messages/**`, `/users/email/{email}`, `/movies/**`, and `/ml/**`, are **unauthenticated** in Spring Boot. `/admin/**` does NOT enforce `ADMIN` role.
- **Dangerous Spring Behaviors Django MUST NOT Reproduce:**
  1. **Returning password hashes:** Spring serializes `User.password` in `UserController`, `AdminUserDetailDto`, `FollowController.getFriends`, and `AdminController.updateUserRole`. Django serializers must NEVER expose `password`.
  2. **Accepting unhashed passwords:** `POST /users` (`UserService.saveUser`) persists raw `User.password` without hashing. Django must only create users via `create_user()` / `set_password()`.
  3. **Arbitrary public user creation:** `POST /users` bypasses registration controls. Django must restrict user creation to `RegisterView` (always `USER`) or admin-only endpoints.
  4. **Plaintext password comparison:** `AuthController.login` has a legacy plaintext password check fallback. Django must use PBKDF2/Argon2/BCrypt password verification only.
  5. **Insecure login error differences:** `AuthController.login` returns `"Invalid email or password."` for unknown emails vs `"Incorrect password."` for wrong passwords, enabling user enumeration. Django must return a generic invalid-credentials error.
  6. **Unprotected `/admin/**` routes:** Django Phase 3 must enforce `IsAuthenticated` + `role == 'ADMIN'` on all `/admin/**` endpoints.

---

## 3. Phase 3 API Compatibility Decisions (Django vs. React/Spring)

1. **Trailing-Slash Routes:**
   - *Current:* Django defaults to `APPEND_SLASH=True` (`/api/auth/register/`), while Spring/React use no trailing slash (`/auth/register`, `/movies`, etc.).
   - *Decision:* In Phase 3, configure DRF `SimpleRouter(trailing_slash=False)` or explicit `re_path` / dual URL patterns without `301` redirects on `POST`/`PUT`/`DELETE` so React requests without trailing slashes succeed directly.
2. **DRF Pagination vs. Spring Bare Arrays:**
   - *Current:* `config/settings.py` globally sets `DEFAULT_PAGINATION_CLASS = PageNumberPagination` (`PAGE_SIZE = 20`), which wraps list responses in `{"count", "next", "previous", "results"}`. Spring returns bare JSON arrays (`[...]`).
   - *Decision:* In Phase 3, set `pagination_class = None` on endpoints consumed as bare arrays by React (`GET /movies`, `GET /ratings`, `GET /watchlist/{userId}`, `GET /follow/...`, `GET /messages/...`, `GET /admin/users`) to preserve exact React compatibility.
3. **JSON Casing (`snake_case` vs. `camelCase`):**
   - *Current:* Django model fields use `snake_case` (`user_id`, `movie_id`, `review_text`, `added_at`, etc.), whereas Spring/React expect `camelCase` (`userId`, `movieId`, `reviewText`, `addedAt`, etc.).
   - *Decision:* Phase 3 DRF serializers will explicitly map field names using `source='...'` (or a dedicated `camelCase` serializer layer) to emit and accept `camelCase` JSON matching the Spring DTOs while keeping PostgreSQL columns `snake_case`.
