# Putting the site online for free

This guide uses only free plans and needs no payment card. **Never add a card at Render or Neon**:
without one, neither can charge you. If you reach a free limit, the site pauses instead.

| Part | Where | Free limits (read on 23 December 2026) |
|---|---|---|
| Website | Render static site | Shares 5 GB of outbound traffic a month with the other two |
| Django | Render web service | 512 MB of memory and a tenth of a processor; sleeps after 15 minutes without visitors |
| Recommendations | Render web service | The same |
| Database | Neon Postgres | 1 GB; 100 compute hours and 5 GB of traffic a month; sleeps after 5 minutes |

The two Render web services share 750 running hours a month and there are 500 build minutes.

**What visitors notice:** after a quiet period, the first visit takes a minute or two, and the site says
that the server is waking up. Recommendations can take a little longer and then load by themselves. Don't use
a service that keeps the site awake: both services would then use up the 750 hours in about 15 days.

Profile photos are kept in the database, about 20 KB each, so they need no disk.

## Before you start: the MovieLens licence

The site shows films from MovieLens 32M and builds recommendations from its ratings. Its licence allows
use for research purposes, and passing the data on, also changed, under the same conditions. It forbids
commercial use without permission and any suggestion that GroupLens or the University of Minnesota
endorses the site.

So: **keep the site free, without advertising or payments**, and leave the Credits page and
the link to it at the bottom of every page. TMDB asks for that too. The licence speaks of research and
doesn't mention personal websites. If you want certainty, ask GroupLens at the address in the dataset's
README.

The repository doesn't contain the data. The build of `moviezone-ml` downloads the official archive
from GroupLens, checks it and keeps a selection of a million ratings. No page serves the files.

## 1. Put this version on GitHub

Render reads `render.yaml` from GitHub, so the branch with these files must be merged into `main` and
pushed first.

## 2. Create the database (Neon)

1. Go to https://neon.com and sign up. Choose the **Free** plan.
2. Create a project named `moviezone`. For the region, choose **AWS Asia Pacific (Singapore)**, which is
   near the Render services. (To use another region, change both `region:` lines in `render.yaml`
   before step 3. A region can't be changed later.)
3. Choose the branch in the menu at the top of the sidebar, open **Postgres database > Computes**, click
   **Edit**, and set the maximum size to **0.25 CU**. The monthly hours then last for 400 hours of use.
4. Click **Connect**, turn **Connection pooling** off, and copy the connection string. It starts with
   `postgresql://`. It contains the database password: don't share it or save it in the project.

## 3. Create the services (Render)

1. Go to https://render.com and sign up with GitHub. Stay on the free **Hobby** plan and don't add a card.
   If Render asks for one, stop: something other than a free plan is selected.
2. Click **New > Blueprint** and connect the `Movie-Recommendation-System` repository, branch `main`.
3. Render lists three services: `moviezone-ml`, `moviezone-api` and `moviezone-web`. Check that both
   web services say **Free**.
4. When asked for `DATABASE_URL`, paste the connection string from Neon. For `TMDB_API_KEY`, paste the
   short **API Key** from https://www.themoviedb.org/settings/api to get posters and trailers, or enter
   `none`. Render fills in the other values.
5. Click **Deploy Blueprint**. The first build takes several minutes.

The first start of `moviezone-api` creates the tables and gets 9,291 movies from
`moviezone-ml`. While that service is still building, it tries again every 30 seconds. Its log then says
`created 9291`. With a TMDB key, it then gets the posters in the background, newest films first, and
the log ends with `Done: ... with a poster`. This took 11 minutes on a laptop and may take longer here.
The site already works meanwhile; films without a poster show a drawn cover. Keep a page of the site in
use until it is done: if the service falls asleep before that, the next start continues.

To add or change the key later, open **Environment** in `moviezone-api`, set `TMDB_API_KEY` and save.

## 4. Make yourself an admin

1. Open the address of `moviezone-web` and register with your email address.
2. In Neon, open the **SQL Editor** and run this with your address:

   ```sql
   UPDATE accounts_user SET role = 'ADMIN', is_staff = true, is_superuser = true
   WHERE email = 'you@example.com';
   ```

   It must report one changed row. If not, check the address; it is stored in lower case.
3. Log out of the site and in again.

## 5. Check that it works

1. `https://<address of moviezone-api>/health` shows `{"status": "ok"}`.
2. `https://<address of moviezone-ml>/docs` shows "Not Found", and `/ready` asks for a key.
3. On the site: log in, search for "Matrix", rate three films, and open the dashboard. If it says
   "Waking up the recommendations", they load by themselves. After three minutes without them, look at
   the log of `moviezone-ml`.
4. Reload on the Movies page. It must not show "Not Found".
5. Open a second tab after 20 quiet minutes. It should say that the server is waking up, then work.

### If something is wrong

| What you see | What to do |
|---|---|
| Every page says the server is waking up for minutes | Open the log of `moviezone-api`. A wrong `DATABASE_URL` is the most likely cause |
| The website can't reach Django, although `/health` works | Compare the values below, correct them, and redeploy that service |
| "Too many requests" when you log in once | See "Rate limits" below |
| No movies | Check that `moviezone-ml` was built: its build downloads 239 MB from GroupLens. Then use **Manual Deploy > Restart service** on `moviezone-api` |

These values must hold the addresses that Render shows for your services, without a `/` at the end:

| Service | Name | Value |
|---|---|---|
| moviezone-web | `VITE_API_BASE_URL` | Address of moviezone-api, with `https://` |
| moviezone-api | `ALLOWED_HOSTS` | Address of moviezone-api, without `https://` |
| moviezone-api | `CSRF_TRUSTED_ORIGINS` | Address of moviezone-api, with `https://` |
| moviezone-api | `CORS_ALLOWED_ORIGINS` | Address of moviezone-web, with `https://` |
| moviezone-api | `ML_SERVICE_BASE_URL` | Address of moviezone-ml, with `https://` |
| moviezone-api | `ML_SERVICE_API_KEY` | The same value as in moviezone-ml |

**Rate limits.** `TRUSTED_PROXIES` is 1. Render doesn't document how many proxies it adds to the
forwarded address, so several visitors may share one login limit. That is safe, only stricter. Don't
raise the number without checking: if it is too high, visitors can avoid the limits.

**A tighter security policy (optional).** In `render.yaml`, replace `https://*.onrender.com` with the
exact address of `moviezone-api`, then sync the Blueprint.

## Updating, stopping and removing

- **Update:** new code doesn't deploy by itself. After pushing to `main`, click **Manual Deploy** on the
  service. The exception is `render.yaml`: Render applies its changes as soon as they are on `main`.
- **Go back:** in the service's list of deploys, choose an earlier one and click **Rollback**. The
  database isn't rolled back.
- **Pause:** click **Suspend** in the settings of a service.
- **Remove everything:** in Render, delete the Blueprint first, because it would otherwise recreate the
  services, then the three services. In Neon, delete the project. That deletes all accounts and
  ratings for good.
- **Back up:** the free plan has no long-term backups. Run `pg_dump` from your computer from time to
  time, and keep the file outside the project.
- **Usage:** Render shows it under **Billing > Monthly Included Usage**, Neon on the project's page.

## Sources

Read on 23 December 2026. Free plans change, so check them again before you start.

- https://render.com/docs/free and https://render.com/docs/blueprint-spec
- https://render.com/docs/infrastructure-as-code and https://render.com/docs/docker
- https://render.com/docs/environment-variables and https://render.com/docs/health-checks
- https://render.com/docs/static-site-headers and https://render.com/docs/redirects-rewrites
- https://render.com/docs/build-pipeline and https://render.com/docs/outbound-bandwidth
- https://neon.com/docs/introduction/plans and https://neon.com/docs/connect/connection-pooling
- https://grouplens.org/datasets/movielens/32m/ and the README inside the archive
