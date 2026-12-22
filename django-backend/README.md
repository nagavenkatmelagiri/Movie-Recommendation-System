# MovieZone API (Django)

The API behind the website: accounts, movies, ratings, watchlists, follows, chat and admin pages.
It stores everything in PostgreSQL and gets recommendations from the
[FastAPI service](../ml-recommendation/README.md).

Set up the whole project with the [main README](../README.md). This file covers Django only.

## Settings

Django reads `django-backend/.env`. Copy `.env.example` to start.

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | `postgres://user:password@localhost:5432/database`. Required |
| `DJANGO_SECRET_KEY` | Random secret of at least 43 characters. Required |
| `DEBUG` | `True` for development only. Off if missing |
| `ALLOWED_HOSTS` | Host names of this API, separated by commas. Required when `DEBUG` is off |
| `CORS_ALLOWED_ORIGINS` | Addresses of the website, separated by commas |
| `CSRF_TRUSTED_ORIGINS` | Address of this API behind an HTTPS proxy, for the Django admin |
| `ML_SERVICE_BASE_URL`, `ML_SERVICE_API_KEY`, `ML_SERVICE_TIMEOUT_SECONDS` | The recommendation service |
| `ML_SERVICE_SLEEPS` | `True` on free hosting: no answer from that service is shown as "warming up" |
| `HTTPS_ONLY` | HTTPS redirect, HSTS and secure cookies. On unless `DEBUG` is on |
| `HSTS_SECONDS`, `HSTS_INCLUDE_SUBDOMAINS`, `HSTS_PRELOAD` | HSTS details. One hour, off and off |
| `TRUSTED_PROXIES` | Number of proxies in front of Django. 0 ignores their headers |
| `LOG_LEVEL` | Level for this project's own log messages. `INFO` |

## Commands

Run these in `django-backend`, with the virtual environment's Python.

```bash
python manage.py migrate
python manage.py runserver 8000
python manage.py createsuperuser           # an admin account
python manage.py import_movielens --dry-run
python manage.py import_movielens
python manage.py test
```

**Importing movies** needs the dataset; see `ml-recommendation/README.md`. Movies are matched on
`movielens_id`, so the command can be rerun safely. It adds missing movies, fills in an empty genre and
never deletes a movie. When you move from an older MovieLens dataset, everything people added stays: the
genre "Children's" becomes "Children", and a film that has a new MovieLens ID gets it. A movie an admin
deleted is added again. Use `--path` if the dataset is in another folder, or `--from-ml-service` to get
the movies from the running recommendation service.

**In production**, Gunicorn runs the API with `gunicorn.conf.py` (Linux and macOS only) and
WhiteNoise serves the files of the Django admin after `python manage.py collectstatic`. The
`Dockerfile` does both. Check the settings with `python manage.py check --deploy`.

## API

All routes are in [API_CONTRACT.md](API_CONTRACT.md). `GET /health` needs no login. The history of
the move from Spring Boot is in [MIGRATION_STATUS.md](MIGRATION_STATUS.md).
