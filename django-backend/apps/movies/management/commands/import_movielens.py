import html
import re
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.movies.models import Movie

DEFAULT_DATASET_DIR = settings.BASE_DIR.parent / 'ml-recommendation' / 'dataset' / 'ml-1m'
YEAR_PATTERN = re.compile(r'\((\d{4})\)\s*$')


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
        parser.add_argument('--dry-run', action='store_true', help='Show the counts without saving anything.')

    def handle(self, *args, **options):
        path = Path(options['path']) / 'movies.dat'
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
