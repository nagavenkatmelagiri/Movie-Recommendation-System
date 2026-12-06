# Phase 2: Domain Model Mapping (Spring Boot to Django)

This document maps the inspected Java entities, repositories, and services from `springboot-backend/movie-recommendation` to the Django domain models in `django-backend/apps/`.

> **Note on Source-Established Behavior:** Where the Spring Boot JPA `@Entity` classes do not declare explicit database-level constraints, cascade rules, or indexes, those gaps are noted below rather than invented. Behavioral rules enforced in Spring Boot `@Service` classes (such as score bounds in `RatingService` and duplicate prevention in `RatingService`, `WatchlistService`, and `FollowService`) are preserved in Django using model validators and database constraints.

---

## 0. User Reference (`accounts.User` — Phase 1 + Phase 2.2)
- **Spring Entity:** `User.java` (`@Table(name = "users")`, PK `userId` `Long`)
- **Django Model:** `apps.accounts.models.User` (`AUTH_USER_MODEL = 'accounts.User'`, PK `user_id` `BigAutoField`)
- Reused directly by all Phase 2 models via `settings.AUTH_USER_MODEL`.
- `User.name` is nullable (`null=True, blank=True`) in both Spring (`private String name;`) and Django.
- **Role Authority (Phase 2.2):**
  - `role` is non-nullable `CharField(max_length=50, choices=UserRole.choices, default=UserRole.USER)` restricted to `USER` and `ADMIN`, enforced at the DB level by `CheckConstraint` `accounts_user_valid_role`.
  - `role` represents the **API-level authority** (`USER` / `ADMIN` returned in JWT/API responses). Django's `is_staff` and `is_superuser` flags control **Django administration access** only.
  - Public registration (`RegisterSerializer`) ignores any client-supplied `role` and always assigns `USER`. `UserManager.create_superuser` requires `is_staff=True` and `is_superuser=True` (raising `ValueError` if explicitly passed as `False`) and always assigns `role=UserRole.ADMIN`.
- **Email Normalization & Uniqueness (Phase 2.2 / 2.3):**
  - `UserManager.normalize_email` strips whitespace and lowercases the full email (`email.strip().lower()`), applied in `create_user()`, `User.save()`, and `RegisterSerializer.validate_email()`.
  - `UserManager.get_by_natural_key` normalizes the username/email before lookup so Django `ModelBackend` authentication succeeds regardless of email casing.
  - Database-level case-insensitive uniqueness is enforced via `UniqueConstraint(Lower('email'), name='accounts_user_email_ci_unique')`.
  - **Lowercase `CHECK` Constraint Assessment:** Verified `SELECT COUNT(*) FROM accounts_user WHERE email <> lower(email)` is `0`. An additional DB `CHECK (email = lower(email))` constraint was intentionally NOT added because `User.objects.bulk_create()` bypasses `User.save()`, whereas `accounts_user_email_ci_unique` already prevents duplicate case-insensitive emails safely without breaking ORM `bulk_create` or fixture loading.

---

## 1. Movie Model (`apps.movies.models.Movie`)
- **Spring Source:** `Movie.java`, `MovieRepository.java`, `MovieService.java`, `MovieController.java`
- **Django Table:** `movies`

| Spring Field (`Movie.java`) | Java Type | Django Field | Django Type | PK / FK | Null / Blank | Default | Constraints / Indexes |
|---|---|---|---|---|---|---|---|
| `movieId` | `Long` (`@Id`, `IDENTITY`) | `movie_id` | `BigAutoField` | PK | `null=False` | Auto-increment | Primary Key |
| `title` | `String` | `title` | `CharField(max_length=255)` | — | `null=False, blank=False` | None | — |
| `genre` | `String` | `genre` | `CharField(max_length=255)` | — | `null=True, blank=True` | `None` | — |
| `releaseYear` | `int` (primitive) | `release_year` | `IntegerField` | — | `null=False` | None | — |
| *(Future dataset)* | — | `movielens_id` | `IntegerField` | — | `null=True, blank=True` | `None` | `unique=True` |
| *(Future dataset)* | — | `tmdb_id` | `IntegerField` | — | `null=True, blank=True` | `None` | `unique=True` |
| *(Future dataset)* | — | `poster_url` | `CharField(max_length=500)` | — | `null=True, blank=True` | `None` | Supports relative TMDB paths |
| *(Future dataset)* | — | `overview` | `TextField` | — | `null=True, blank=True` | `None` | — |

- **Timestamps:** None in `Movie.java`.
- **Ordering:** `['-release_year', 'title', 'movie_id']` in Django `Meta` (deterministic tiebreaker on `movie_id`).
- **Nullability Decision (Phase 2.1):**
  - `genre` is `null=True, blank=True` to preserve compatibility with `Movie.java` and `MovieService.saveMovie()`, which allow saving a `Movie` with `genre=null` (and `RatingService.saveRating()` explicitly handles `incomingMovie.getGenre() == null`).
  - `title` remains non-nullable (`null=False, blank=False`) as a deliberate domain integrity rule: `RatingService.saveRating()` rejects empty/null movie titles, and a movie catalog record requires a title for identity and `__str__`.

---

## 2. Rating Model (`apps.ratings.models.Rating`)
- **Spring Source:** `Rating.java`, `RatingRepository.java`, `RatingService.java`
- **Django Table:** `ratings`

| Spring Field (`Rating.java`) | Java Type | Django Field | Django Type | PK / FK | Null / Blank | Default | Constraints / Indexes |
|---|---|---|---|---|---|---|---|
| `ratingId` | `Long` (`@Id`, `IDENTITY`) | `rating_id` | `BigAutoField` | PK | `null=False` | Auto-increment | Primary Key |
| `score` | `int` (primitive) | `score` | `IntegerField` | — | `null=False` | None | Validators: `MinValueValidator(1)`, `MaxValueValidator(5)`; DB `CheckConstraint` (`1 <= score <= 5`) |
| `reviewText` | `String` (`@Column(length = 2000)`) | `review_text` | `CharField(max_length=2000)` | — | `null=True, blank=True` | `None` | — |
| `movie` | `Movie` (`@ManyToOne`, `@JoinColumn(name="movie_id")`) | `movie` | `ForeignKey(Movie)` | FK (`movie_id`) | `null=False` | None | `on_delete=models.CASCADE`, `related_name='ratings'` |
| `user` | `User` (`@ManyToOne`, `@JoinColumn(name="user_id")`) | `user` | `ForeignKey(AUTH_USER_MODEL)` | FK (`user_id`) | `null=False` | None | `on_delete=models.CASCADE`, `related_name='ratings'` |

- **Timestamps:** None in `Rating.java`.
- **Unique Constraints:** `UniqueConstraint(fields=['user', 'movie'], name='unique_user_movie_rating')`.
- **Indexes (Phase 2.1):** Single-column FK indexes on `user_id` and `movie_id` plus the composite unique index created by `unique_user_movie_rating`. The previously added explicit `Index(fields=['user', 'movie'])` was removed as redundant.
- **Cascade / Deletion Behavior:** `Rating.java` does not specify JPA `cascade` or `ON DELETE` rules. Django uses `on_delete=models.CASCADE` for both `user` and `movie` because a rating has no valid domain meaning without both its author and target movie, and orphaned ratings would skew collaborative filtering.

---

## 3. Watchlist Model (`apps.watchlist.models.Watchlist`)
- **Spring Source:** `Watchlist.java`, `WatchlistRepository.java`, `WatchlistService.java`
- **Django Table:** `watchlist`

| Spring Field (`Watchlist.java`) | Java Type | Django Field | Django Type | PK / FK | Null / Blank | Default | Constraints / Indexes |
|---|---|---|---|---|---|---|---|
| `id` | `Long` (`@Id`, `IDENTITY`) | `id` | `BigAutoField` | PK | `null=False` | Auto-increment | Primary Key |
| `userId` | `Long` | `user` | `ForeignKey(AUTH_USER_MODEL)` | FK (`db_column='user_id'`) | `null=False` | None | `on_delete=models.CASCADE`, `related_name='watchlists'` |
| `movieId` | `Long` | `movie` | `ForeignKey(Movie)` | FK (`db_column='movie_id'`) | `null=False` | None | `on_delete=models.CASCADE`, `related_name='watchlisted_by'` |
| `status` | `String` | `status` | `CharField(max_length=50)` | — | `null=False, blank=False` | `WatchlistStatus.PLAN_TO_WATCH` | `choices=WatchlistStatus.choices`; DB `CheckConstraint` (`watchlist_valid_status`) |
| `notes` | `String` (`columnDefinition = "TEXT"`) | `notes` | `TextField` | — | `null=True, blank=True` | `None` | — |
| `userRating` | `Integer` | `user_rating` | `IntegerField` | — | `null=True, blank=True` | `None` | — |
| `addedAt` | `LocalDateTime` | `added_at` | `DateTimeField` | — | `null=False` | `auto_now_add=True` | — |
| `updatedAt` | `LocalDateTime` | `updated_at` | `DateTimeField` | — | `null=False` | `auto_now=True` | — |

- **Enum Values (`WatchlistStatus` `TextChoices`):**
  - `PLAN_TO_WATCH` (`'Plan to Watch'`)
  - `WATCHING` (`'Watching'`)
  - `COMPLETED` (`'Completed'`)
  - `FAVORITE` (`'Favorite'`)
- **Unique Constraints:** `UniqueConstraint(fields=['user', 'movie'], name='unique_user_movie_watchlist')` (reflecting `WatchlistService.saveOrUpdate` upsert by `userId` and `movieId`).
- **Cascade / Deletion Behavior:** `Watchlist.java` stores raw `userId`/`movieId` `Long`s without JPA `@ManyToOne`. Django uses `ForeignKey` with `db_column='user_id'` / `db_column='movie_id'` and `on_delete=models.CASCADE` so deleting a user or movie removes personal watchlist entries that no longer have a valid owner or target.

---

## 4. Follow Model (`apps.social.models.Follow`)
- **Spring Source:** `Follow.java`, `FollowRepository.java`, `FollowService.java`
- **Django Table:** `follows`

| Spring Field (`Follow.java`) | Java Type | Django Field | Django Type | PK / FK | Null / Blank | Default | Constraints / Indexes |
|---|---|---|---|---|---|---|---|
| `id` | `Long` (`@Id`, `IDENTITY`) | `id` | `BigAutoField` | PK | `null=False` | Auto-increment | Primary Key |
| `followerId` | `Long` | `follower` | `ForeignKey(AUTH_USER_MODEL)` | FK (`db_column='follower_id'`) | `null=False` | None | `on_delete=models.CASCADE`, `related_name='following'` |
| `followingId` | `Long` | `following` | `ForeignKey(AUTH_USER_MODEL)` | FK (`db_column='following_id'`) | `null=False` | None | `on_delete=models.CASCADE`, `related_name='followers'` |

- **Timestamps:** None in `Follow.java`.
- **Constraints:**
  - `UniqueConstraint(fields=['follower', 'following'], name='unique_follow_relationship')` (reflecting `FollowService.followUser` idempotency).
  - `CheckConstraint(condition=~Q(follower=F('following')), name='prevent_self_follow')` (domain safety rule preventing self-follow).
- **Cascade / Deletion Behavior:** `Follow.java` stores raw `Long` IDs without FKs; Django uses `ForeignKey` with `on_delete=models.CASCADE` so deleting either user removes broken social graph edges.

---

## 5. ChatMessage Model (`apps.chat.models.ChatMessage`)
- **Spring Source:** `ChatMessage.java`, `ChatMessageRepository.java`, `ChatMessageService.java`
- **Django Table:** `chat_messages`

| Spring Field (`ChatMessage.java`) | Java Type | Django Field | Django Type | PK / FK | Null / Blank | Default | Constraints / Indexes |
|---|---|---|---|---|---|---|---|
| `id` | `Long` (`@Id`, `IDENTITY`) | `id` | `BigAutoField` | PK | `null=False` | Auto-increment | Primary Key |
| `senderId` | `Long` | `sender` | `ForeignKey(AUTH_USER_MODEL)` | FK (`db_column='sender_id'`) | `null=True, blank=True` | `None` | `on_delete=models.SET_NULL`, `related_name='sent_messages'` |
| `senderName` | `String` | `sender_name` | `CharField(max_length=255)` | — | `null=True, blank=True` | `None` | Denormalized name |
| `receiverId` | `Long` | `receiver` | `ForeignKey(AUTH_USER_MODEL)` | FK (`db_column='receiver_id'`) | `null=True, blank=True` | `None` | `on_delete=models.SET_NULL`, `related_name='received_messages'` |
| `receiverName` | `String` | `receiver_name` | `CharField(max_length=255)` | — | `null=True, blank=True` | `None` | Denormalized name |
| `message` | `String` (`@Column(length = 2000)`) | `message` | `CharField(max_length=2000)` | — | `null=True, blank=True` | `None` | — |
| `sharedMovieId` | `Long` | `shared_movie` | `ForeignKey(Movie)` | FK (`db_column='shared_movie_id'`) | `null=True, blank=True` | `None` | `on_delete=models.SET_NULL` |
| `sharedMovieTitle` | `String` | `shared_movie_title` | `CharField(max_length=255)` | — | `null=True, blank=True` | `None` | Denormalized title |
| `sharedMovieGenre` | `String` | `shared_movie_genre` | `CharField(max_length=255)` | — | `null=True, blank=True` | `None` | Denormalized genre |
| `sharedMoviePoster` | `String` | `shared_movie_poster` | `CharField(max_length=500)` | — | `null=True, blank=True` | `None` | Denormalized poster URL / path |
| `sharedListType` | `String` | `shared_list_type` | `CharField(max_length=255)` | — | `null=True, blank=True` | `None` | — |
| `createdAt` | `LocalDateTime` | `created_at` | `DateTimeField` | — | `null=False` | `auto_now_add=True` | — |

- **Read / Status Fields:** None in `ChatMessage.java`.
- **Ordering:** `['created_at', 'id']` in Django `Meta` (deterministic tiebreaker matching `ChatMessageRepository.findConversation` `ORDER BY m.createdAt ASC`).
- **Nullability Decision (Phase 2.1):** `sender_name` and `receiver_name` are `null=True, blank=True` because Spring `User.name`, `ChatMessage.senderName`, and `ChatMessage.receiverName` are all nullable (and `ChatMessageService.sendMessage` copies `User.getName()` directly without a fallback).
- **Cascade / Deletion Behavior (Phase 2.1):**
  - `sender`, `receiver`, and `shared_movie` all use `on_delete=models.SET_NULL` (`null=True, blank=True`). Deleting one participant or a shared movie preserves the remaining participant's chat conversation history along with the denormalized `sender_name`, `receiver_name`, and `shared_movie_*` fields.
