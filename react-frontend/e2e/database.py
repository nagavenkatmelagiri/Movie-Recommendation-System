"""
Creates or drops the temporary database of the browser tests.
Run by run.mjs with DJANGO_SETTINGS_MODULE=config.e2e_settings, which refuses any other database.

usage: database.py create <dataset folder> | drop
"""
import csv
import os
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'django-backend'))

import django  # noqa: E402

django.setup()

import psycopg2  # noqa: E402
from django.conf import settings  # noqa: E402
from django.core.management import call_command  # noqa: E402
from psycopg2 import sql  # noqa: E402

GENRES = ('Action', 'Comedy', 'Drama', 'Thriller', 'Romance')
NAMED = {
    1: ('Toy Story (1995)', "Animation|Children|Comedy"),
    2: ('Matrix, The (1999)', 'Action|Sci-Fi|Thriller'),
    3: ("Bug's Life, A (1998)", "Animation|Children|Comedy"),
    4: ('Blade Runner (1982)', 'Film-Noir|Sci-Fi'),
}


def run_on_server(statement):
    db = settings.DATABASES['default']
    connection = psycopg2.connect(
        dbname='postgres', user=db['USER'], password=db['PASSWORD'], host=db['HOST'], port=db['PORT'] or 5432,
    )
    try:
        connection.autocommit = True
        with connection.cursor() as cursor:
            cursor.execute(sql.SQL(statement).format(sql.Identifier(db['NAME'])))
    finally:
        connection.close()


def write_dataset(folder):
    rng = random.Random(5)
    movies = dict(NAMED)
    for i in range(5, 121):
        movies[i] = (f'Sample Film {i:03d} ({1950 + i % 45})', '|'.join(rng.sample(GENRES, 2)))
    with (folder / 'movies.csv').open('w', encoding='utf-8', newline='') as out:
        csv.writer(out).writerows([('movieId', 'title', 'genres'), *((i, t, g) for i, (t, g) in movies.items())])
    with (folder / 'ratings.csv').open('w') as out:
        out.write('userId,movieId,rating\n')
        for user in range(1, 101):
            for movie in rng.sample(sorted(movies), 30):
                out.write(f'{user},{movie},{rng.randint(1, 10) / 2}\n')


def create(folder):
    write_dataset(folder)
    run_on_server('CREATE DATABASE {} TEMPLATE template0')
    call_command('migrate', verbosity=0)
    call_command('import_movielens', '--path', str(folder))
    from django.utils import timezone

    from apps.accounts.models import User
    from apps.movies.models import Movie

    Movie.objects.filter(movielens_id=118).update(
        tmdb_poster_path='/sample118.png', tmdb_overview='A description from TMDB.',
        tmdb_trailer_key='sample-t118', tmdb_fetched_at=timezone.now(),
    )

    User.objects.create_superuser(email='admin@e2e.test', password=os.environ['E2E_PASSWORD'], name='E2E Admin')


if __name__ == '__main__':
    if sys.argv[1] == 'create':
        create(Path(sys.argv[2]))
    elif sys.argv[1] == 'drop':
        run_on_server('DROP DATABASE IF EXISTS {} WITH (FORCE)')
