import hashlib
import html
import io
import re
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.movies.models import Movie

DEFAULT_DATASET_DIR = settings.BASE_DIR.parent / 'ml-recommendation' / 'dataset' / 'ml-1m'
DOWNLOAD_URL = 'https://files.grouplens.org/datasets/movielens/ml-1m.zip'
# The same archive as in ml-recommendation/fetch_movielens.py
DOWNLOAD_SHA256 = 'a6898adb50b9ca05aa231689da44c217cb524e7ebd39d264c56e2832f2c54e20'
YEAR_PATTERN = re.compile(r'\((\d{4})\)\s*$')


def download_movies_file(folder):
    """Save movies.dat from the official archive, or raise CommandError. Nothing else is kept."""
    try:
        with urllib.request.urlopen(DOWNLOAD_URL, timeout=60) as response:
            data = response.read(20_000_000)
    except OSError as exc:
        raise CommandError(f'MovieLens could not be downloaded from GroupLens: {exc}') from exc
    if hashlib.sha256(data).hexdigest() != DOWNLOAD_SHA256:
        raise CommandError('The downloaded file is not the expected MovieLens 1M archive.')
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        (Path(folder) / 'movies.dat').write_bytes(archive.read('ml-1m/movies.dat'))


def read_movielens_movies(path):
    """Parse movies.dat (latin-1, `id::title (year)::Genre|Genre`) and reject anything malformed."""
    movies = {}
    # Split on \n only: str.splitlines() would also split on latin-1 control characters.
    for number, line in enumerate(path.read_bytes().decode('latin-1').split('\n'), start=1):
        line = line.strip()
        if not line:
            continue
        parts = line.split('::')
        year = YEAR_PATTERN.search(parts[1]) if len(parts) == 3 else None
        if not year or not re.fullmatch(r'[0-9]+', parts[0]) or int(parts[0]) < 1:
            raise CommandError(f'{path.name} line {number} is not in the MovieLens 1M format.')
        movielens_id = int(parts[0])
        if movielens_id in movies:
            raise CommandError(f'{path.name} line {number} repeats MovieLens ID {movielens_id}.')
        movies[movielens_id] = Movie(
            movielens_id=movielens_id,
            title=html.unescape(parts[1]).strip(),
            genre=parts[2].strip() or None,
            release_year=int(year.group(1)),
        )
    if not movies:
        raise CommandError(f'{path.name} contains no movies.')
    return movies


class Command(BaseCommand):
    help = (
        'Add the MovieLens 1M movies to the catalog. Safe to rerun: movies are matched on '
        'movielens_id, only an empty genre is filled in, and nothing is deleted. '
        'MovieLens users and ratings are not imported.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--path',
            default=str(DEFAULT_DATASET_DIR),
            help='Folder that contains movies.dat (default: %(default)s)',
        )
        parser.add_argument(
            '--download', action='store_true',
            help='Get movies.dat from GroupLens instead of a folder. It is deleted after the import.',
        )
        parser.add_argument(
            '--if-empty', action='store_true',
            help='Do nothing if the catalog already has MovieLens movies. For running at every start.',
        )
        parser.add_argument('--dry-run', action='store_true', help='Show the counts without saving anything.')

    def handle(self, *args, **options):
        if options['if_empty'] and Movie.objects.filter(movielens_id__isnull=False).exists():
            self.stdout.write('The catalog already has MovieLens movies.')
            return
        if options['download']:
            with tempfile.TemporaryDirectory() as folder:
                download_movies_file(folder)
                self.import_movies(folder, options)
        else:
            self.import_movies(options['path'], options)

    def import_movies(self, folder, options):
        path = Path(folder) / 'movies.dat'
        if not path.is_file():
            raise CommandError(
                f'MovieLens file not found: {path}\n'
                'Download MovieLens 1M (see ml-recommendation/README.md) or pass its folder with --path.'
            )
        dataset = read_movielens_movies(path)

        with transaction.atomic():
            existing = {
                movie.movielens_id: movie
                for movie in Movie.objects.select_for_update().filter(movielens_id__in=dataset)
            }
            to_create = [movie for ml_id, movie in dataset.items() if ml_id not in existing]
            to_update = []
            for ml_id, movie in existing.items():
                if not movie.genre and dataset[ml_id].genre:
                    movie.genre = dataset[ml_id].genre
                    to_update.append(movie)

            new_keys = {(movie.title.casefold(), movie.release_year) for movie in to_create}
            same_title = [
                f'#{movie_id} {title}'
                for movie_id, title, year in Movie.objects.filter(movielens_id__isnull=True).values_list(
                    'movie_id', 'title', 'release_year'
                )
                if (title.casefold(), year) in new_keys
            ]

            if not options['dry_run']:
                Movie.objects.bulk_create(to_create, batch_size=1000)
                Movie.objects.bulk_update(to_update, ['genre'], batch_size=1000)

        if same_title:
            self.stderr.write(self.style.WARNING(
                f'{len(same_title)} existing movie(s) have the same title and year but no MovieLens ID, '
                f'so the catalog lists both: {", ".join(same_title[:10])}'
            ))
        prefix = 'Dry run, nothing saved. ' if options['dry_run'] else ''
        self.stdout.write(self.style.SUCCESS(
            f'{prefix}Read {len(dataset)} movies: created {len(to_create)}, updated {len(to_update)}, '
            f'skipped {len(dataset) - len(to_create) - len(to_update)}.'
        ))
