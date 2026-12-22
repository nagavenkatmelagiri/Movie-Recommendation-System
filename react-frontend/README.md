# MovieZone website (React)

Set up the whole project with the [main README](../README.md). This file covers the website only.

| Command | What it does |
|---|---|
| `npm ci` | Installs the packages |
| `npm run dev` | Starts the website at http://localhost:5173 |
| `npm test` | Runs the fast tests |
| `npm run test:e2e` | Runs the browser tests (see below) |
| `npm run build` | Builds the website into `dist/` |

## Settings

Set these as environment variables or in `react-frontend/.env`. Visitors can see both values, so
never put a secret here.

- `VITE_API_BASE_URL`: the address of Django, without a path. Development uses
  `http://localhost:8000` if it is missing; `npm run build` stops instead.
- `VITE_API_SLEEPS`: `true` on free hosting. The site then waits for a sleeping server and says so.
- `VITE_TMDB_API_KEY`: optional, for posters and trailers from TMDB.

`nginx.conf` is used by the Docker image. Its content security policy lists every host the website
may contact, so add new ones there. The browser tests use the same policy.

## Browser tests

Runs the whole site in a real browser. One command does everything: it creates a temporary
PostgreSQL database with a small made-up catalog, builds the website for production, starts it, Django and the
recommendation service on free ports, runs the tests in `e2e/`, then stops the servers and drops the database.
It refuses to use any database whose name does not start with `moviezone_e2e_`.

It needs:

- PostgreSQL running, and `django-backend/.env` with a `DATABASE_URL` whose user may create databases
- `django-backend/venv` and `ml-recommendation/venv` with their requirements installed
  (or `E2E_DJANGO_PYTHON` and `ML_TEST_PYTHON` pointing to other Python programs)
- Google Chrome. Without it, run `npx playwright install chromium` once.

Playwright arguments go after `--`, for example `npm run test:e2e -- -g "chat"` or
`npm run test:e2e -- --headed --workers 1`. Screenshots of failures are in `e2e/test-results/`.

## Design

Colours, type sizes and spacing are variables in `src/styles/tokens.css`. Films without a poster get a title card
(`src/components/Common/FilmArt.jsx`), coloured by genre. The Archivo font is served by the site itself, under the
SIL Open Font License (`src/fonts/OFL.txt`).
