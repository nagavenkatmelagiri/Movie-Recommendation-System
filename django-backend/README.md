# Django Backend (Migration Phase 1)

This directory contains the new Django backend, serving as the future replacement for the existing Spring Boot application.

## Project Purpose
To provide a highly scalable, Python-native environment for the Movie Recommendation System, allowing seamless integration with future Machine Learning and LLM (Ollama/Hugging Face) architectures.

## Environment Stack
- **Python**: 3.10+
- **Django**: 4.2+ (LTS) / 5.x
- **Django REST Framework**: 3.14+
- **Database**: PostgreSQL
- **Authentication**: JWT (djangorestframework-simplejwt)

## Setup Instructions

1. **Virtual Environment**:
   ```bash
   cd django-backend
   python -m venv venv
   source venv/bin/activate  # On Windows: .\venv\Scripts\activate
   ```

2. **Install Dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

3. **Environment Configuration**:
   - Copy `.env.example` to `.env`.
   - Fill in your `DATABASE_URL` and `DJANGO_SECRET_KEY`. (Do not commit `.env` to source control).

4. **PostgreSQL Configuration**:
   - Django uses `dj-database-url` to parse the `DATABASE_URL` string (e.g., `postgres://user:password@localhost:5432/movie_recommendation`).

5. **Migrations**:
   *(Note: Wait until Phase 2 to run migrations, as it interacts with existing tables)*
   ```bash
   python manage.py makemigrations
   python manage.py migrate
   ```

6. **Import the MovieLens Catalog** (needs `movies.dat`; see `ml-recommendation/README.md`):
   ```bash
   python manage.py import_movielens --dry-run
   python manage.py import_movielens
   ```
   Movies are matched on `movielens_id`, so the command can be rerun safely. It adds missing movies, fills in an empty genre, and never deletes a movie or replaces a value that is already there. A movie an admin deleted is added again. Use `--path` if the dataset is in another folder.

7. **Start Django Server**:
   ```bash
   python manage.py runserver 8081
   ```

## API Endpoints (Phase 1)
- **Health Check**: `GET /api/health/`
- **JWT Login**: `POST /api/auth/login/`
- **JWT Register**: `POST /api/auth/register/`
- **JWT Refresh**: `POST /api/auth/refresh/`

## Current Status
Check `MIGRATION_STATUS.md` for real-time progress on replacing the Spring Boot layer.
