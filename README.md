# MovieZone: Movie Recommendation System

A website where people rate films, keep a watchlist, follow and message each other, and get film
recommendations based on their ratings or on a mood they type in.

| Part | Folder | Port in development |
|---|---|---|
| Website (React, Vite) | `react-frontend` | 5173 |
| API (Django, PostgreSQL) | `django-backend` | 8000 |
| Recommendations (FastAPI) | `ml-recommendation` | 8001 |

The website talks only to Django. Django calls the recommendation service with a shared key.
If that service is down, only recommendations and mood search are missing.

More detail: [Django](django-backend/README.md), [API contract](django-backend/API_CONTRACT.md),
[recommendations](ml-recommendation/README.md), [website](react-frontend/README.md).

## Set up for development

You need Python 3.12 or newer, Node.js 20.19 or newer and PostgreSQL. The commands are for
PowerShell and start in this folder. On Linux and macOS, use `venv/bin/python` instead of
`.\venv\Scripts\python.exe`.

1. **Recommendation service.** Copy `.env.example` to `.env` and set `ML_SERVICE_API_KEY`.

   ```powershell
   cd ml-recommendation
   python -m venv venv
   .\venv\Scripts\python.exe -m pip install -r requirements-dev.txt
   Copy-Item .env.example .env
   ```

2. **Dataset.** Read the [licence limits](#movielens-data-and-its-licence) first. This command downloads
   MovieLens 32M (239 MB) and keeps a selection: 9,291 films from 1902 to 2023 and a million ratings.
   How it chooses is described in [ml-recommendation](ml-recommendation/README.md).

   ```powershell
   cd ml-recommendation
   .\venv\Scripts\python.exe fetch_movielens.py
   ```

3. **Django.** Create an empty PostgreSQL database. Copy `.env.example` to `.env`, then set
   `DATABASE_URL`, `DJANGO_SECRET_KEY` and the same `ML_SERVICE_API_KEY`.

   ```powershell
   cd django-backend
   python -m venv venv
   .\venv\Scripts\python.exe -m pip install -r requirements.txt
   Copy-Item .env.example .env
   # edit .env now
   .\venv\Scripts\python.exe manage.py migrate
   .\venv\Scripts\python.exe manage.py import_movielens
   .\venv\Scripts\python.exe manage.py createsuperuser
   ```

   `createsuperuser` makes an admin account. `import_movielens` can be run again safely.

4. **Website.** It uses `http://localhost:8000` in development, so it needs no settings.

   ```powershell
   cd react-frontend
   npm ci
   ```

## Run

On Windows, double-click `start-site.cmd`. It starts all three parts in windows of their own and opens
http://localhost:5180. Close the windows to stop the site. It uses ports 5180, 8180 and 8001, so
another program on 5173 or 8000 cannot get in the way.

Or start each part in its own terminal, then open http://localhost:5173.

```powershell
cd ml-recommendation; .\venv\Scripts\python.exe -m uvicorn api.app:app --host 127.0.0.1 --port 8001
```

```powershell
cd django-backend; .\venv\Scripts\python.exe manage.py runserver 8000
```

```powershell
cd react-frontend; npm run dev
```

Run `migrate` again after getting a new version of the code.

Someone who forgot their password cannot reset it on the site, which sends no email. You can set a new one:

```powershell
cd django-backend; .\venv\Scripts\python.exe manage.py changepassword person@example.com
```

## Test

Run each line from this folder.

```powershell
cd django-backend; .\venv\Scripts\python.exe manage.py test
cd ml-recommendation; .\venv\Scripts\python.exe -m pytest
cd react-frontend; npm test
cd react-frontend; npm run test:e2e
```

The Django tests and the browser tests (`test:e2e`) create their own temporary databases, so the
database user must be allowed to create databases.

## Run with Docker

This starts PostgreSQL, Django with Gunicorn, the recommendation service and the website.

1. Put the dataset in place (step 1 above). It is mounted read-only and never copied into an image.
2. Copy `.env.example` to `.env` in this folder and fill in the three secrets. Git ignores `.env`.
3. Start everything, then fill the catalog and make an admin:

   ```powershell
   docker compose up --build -d
   docker compose exec django python manage.py import_movielens --from-ml-service
   docker compose exec django python manage.py createsuperuser
   ```

4. Open http://localhost:5173.

The website and Django are published on this computer only; PostgreSQL and the recommendation
service are not published at all. Migrations run each time Django starts.

This Compose setup has its own database, separate from the one you use in development. If ports
8000 or 5173 are taken, see the end of `.env.example`.

### Free hosting

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) explains step by step how to put the site online on free plans.

### On a server

- Put a proxy that handles HTTPS in front of the website and Django, and use the second group of
  values in `.env.example`. The website's build needs the public address of Django in
  `VITE_API_BASE_URL`; rebuild the image if it changes.
- With `DEBUG` off, Django refuses to start with a missing or weak `DJANGO_SECRET_KEY`, or with
  `ALLOWED_HOSTS` missing or set to `*`.
- Set `TRUSTED_PROXIES` to the number of proxies. If it stays 0 behind a proxy, all visitors
  share one address and therefore one rate limit, and HTTPS requests redirect forever. Set it only if
  the proxy is the only way to reach Django: otherwise visitors can fake their address.
- `HSTS_SECONDS` starts at one hour. Raise it once HTTPS works for good, because browsers will
  refuse plain HTTP for that long.
- Back up the `db_data` volume with `pg_dump`.

## Security choices

- **Login tokens** are kept in the browser's `sessionStorage`. They disappear when the tab closes and
  are not sent automatically, so other sites cannot misuse them (CSRF). The downside is that a script
  injected into the page could read them. To limit that, the content security policy in
  `react-frontend/nginx.conf` runs only the site's own scripts, access tokens last 15 minutes, and
  a refresh token works once. HttpOnly cookies would hide tokens from scripts but need CSRF
  protection and changes to every client.
- **Rate limits** per address: 10 logins, 5 registrations and 60 token refreshes a minute. They
  are counted in the memory of one Django process, so Gunicorn runs one worker with eight threads.
  That keeps the setup simple and the limits correct, but one process limits how much traffic the
  site can handle, and a restart resets the counters. More workers need a shared cache such as Redis.
- **Logs** go to the console and hold no tokens, passwords, searches or message text in production.

## MovieLens data and its licence

Recommendations use the [MovieLens 32M dataset](https://grouplens.org/datasets/movielens/32m/) by
GroupLens Research at the University of Minnesota. They do not endorse this project. The licence is
saved next to the data as `README.txt`. In short:

- The data may be used for research purposes. Commercial or revenue-bearing use needs permission from
  GroupLens, so this site must stay free of advertising and payments.
- The data, also in changed form, may be passed on only under the same conditions. This repository does
  not contain it: `fetch_movielens.py` gets it from GroupLens. Never commit the files.
- Acknowledge the dataset in any publication that uses it:

> F. Maxwell Harper and Joseph A. Konstan. 2015. The MovieLens Datasets: History and Context.
> ACM Transactions on Interactive Intelligent Systems (TiiS) 5, 4, Article 19 (December 2015),
> 19 pages. https://doi.org/10.1145/2827872

## Posters and trailers from TMDB

This product uses the TMDB API but is not endorsed or certified by TMDB. Posters are optional: without a
key, films show a drawn cover. Get a free key at https://www.themoviedb.org/settings/api, then double-click
`add-posters.cmd`. It asks for the key, saves it in `django-backend/.env` and gets posters, descriptions and
trailers. Or put `TMDB_API_KEY` there yourself and run:

```powershell
cd django-backend; .\venv\Scripts\python.exe manage.py fetch_posters
```

- The key stays with Django and never reaches the website.
- Films are matched only by the TMDB ID that MovieLens gives them. What an admin entered always wins.
- TMDB's [terms](https://www.themoviedb.org/api-terms-of-use) (read on 22 December 2026) allow free
  non-commercial use with their logo and notice, forbid training AI with their data, and allow keeping it
  for at most 6 months. So `fetch_posters`, which `start-site.cmd` runs at each start, renews data after 150 days, and the site
  hides it after 180. `fetch_posters --remove` deletes all of it.
