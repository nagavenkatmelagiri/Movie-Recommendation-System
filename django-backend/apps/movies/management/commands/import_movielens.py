import csv
import re
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import F, Value
from django.db.models.functions import Replace

from apps.movies.ml_client import MLServiceError, get_catalog
from apps.movies.models import Movie

DEFAULT_DATASET_DIR = settings.BASE_DIR.parent / 'ml-recommendation' / 'dataset' / 'movielens-32m-selection'
NO_GENRES = '(no genres listed)'
YEAR_PATTERN = re.compile(r'\((\d{4})\)\s*$')
MAX_TITLE = Movie._meta.get_field('title').max_length


def read_movies_file(path):
    """The rows of a MovieLens movies.csv as (MovieLens ID, title, genres, TMDB ID), and where each one is."""
    with path.open(encoding='utf-8-sig', newline='') as file:
        reader = csv.DictReader(file)
        if not {'movieId', 'title', 'genres'} <= set(reader.fieldnames or ()):
            raise CommandError(f'{path.name} is not a MovieLens movies.csv: it needs movieId, title and genres.')
        for row in reader:
            yield f'{path.name} line {reader.line_num}', row['movieId'], row['title'], row['genres'], row.get('tmdbId')


def read_ml_service():
    """The same rows from the recommendation service, which knows exactly the movies it can recommend."""
    try:
        movies = get_catalog()
    except MLServiceError as exc:
        raise CommandError(f'The movies could not be read from the recommendation service: {exc}') from exc
    for number, movie in enumerate(movies, start=1):
        yield f'Movie {number} of the service', str(movie['movieId']), movie['title'], '|'.join(movie['genres']), movie.get('tmdbId')


def build_movies(rows):
    """Movies by MovieLens ID, and the titles without a year. Raises CommandError for anything malformed."""
    movies, without_year, tmdb_ids = {}, [], set()
    for place, movielens_id, title, genres, tmdb_id in rows:
        title = (title or '').strip()
        if not re.fullmatch(r'[1-9][0-9]*', movielens_id or '') or not title or genres is None or len(title) > MAX_TITLE:
            raise CommandError(f'{place} is not in the MovieLens format.')
        if tmdb_id and not re.fullmatch(r'[1-9][0-9]{0,8}', str(tmdb_id)):
            raise CommandError(f'{place} has a TMDB ID that is not a number.')
        movielens_id = int(movielens_id)
        if movielens_id in movies:
            raise CommandError(f'{place} repeats MovieLens ID {movielens_id}.')
        year = YEAR_PATTERN.search(title)
        if not year:
            without_year.append(title)
            continue
        genres = genres.strip()
        # MovieLens gives a few films the same TMDB ID. Only the first one keeps it.
        tmdb_id = int(tmdb_id) if tmdb_id and int(tmdb_id) not in tmdb_ids else None
        tmdb_ids.add(tmdb_id)
        movies[movielens_id] = Movie(
            movielens_id=movielens_id,
            tmdb_id=tmdb_id,
            title=title,
            genre=genres if genres and genres != NO_GENRES else None,
            release_year=int(year.group(1)),
        )
    if not movies:
        raise CommandError('The dataset contains no movies.')
    return movies, without_year


def words_of(title):
    return set(re.findall(r'\w+', YEAR_PATTERN.sub('', title).casefold())) - {'a', 'an', 'and', 'of', 'the'}


def shortened(items):
    return ', '.join(items[:10]) + (f' and {len(items) - 10} more' if len(items) > 10 else '')


class Command(BaseCommand):
    help = (
        'Add the MovieLens movies to the catalog. Safe to rerun: movies are matched on movielens_id, '
        "nothing is deleted, and little changes in existing movies: an empty genre or TMDB ID is filled in, a film that "
        'has a new MovieLens ID gets it, and the genre "Children\'s" of older datasets becomes "Children". '
        'MovieLens users and ratings are not imported.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--path',
            default=str(DEFAULT_DATASET_DIR),
            help='Folder that contains movies.csv (default: %(default)s)',
        )
        parser.add_argument(
            '--from-ml-service', action='store_true',
            help='Get the movies from the running recommendation service instead of a folder.',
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
        if options['from_ml_service']:
            rows = read_ml_service()
        else:
            path = Path(options['path']) / 'movies.csv'
            if not path.is_file():
                raise CommandError(
                    f'MovieLens file not found: {path}\n'
                    'Make it with ml-recommendation/fetch_movielens.py or pass its folder with --path.'
                )
            rows = read_movies_file(path)
        dataset, without_year = build_movies(rows)

        with transaction.atomic():
            existing = {
                movie.movielens_id: movie
                for movie in Movie.objects.select_for_update().filter(movielens_id__in=dataset)
            }
            to_create = {ml_id: movie for ml_id, movie in dataset.items() if ml_id not in existing}
            # Newer datasets give a few films another ID. They are recognised by title and year.
            new_ids = {(movie.title.casefold(), movie.release_year): ml_id for ml_id, movie in to_create.items()}
            moved = []
            for movie in Movie.objects.filter(movielens_id__isnull=False).exclude(movielens_id__in=dataset):
                new_id = new_ids.pop((movie.title.casefold(), movie.release_year), None)
                if new_id:
                    movie.movielens_id = new_id
                    del to_create[new_id]
                    moved.append(movie)
            # A TMDB ID belongs to one movie, and one that is already there stays
            taken = set(Movie.objects.filter(tmdb_id__isnull=False).values_list('tmdb_id', flat=True))
            for movie in to_create.values():
                if movie.tmdb_id in taken:
                    movie.tmdb_id = None
            to_update = []
            for movie in [*existing.values(), *moved]:
                source = dataset[movie.movielens_id]
                new_genre = source.genre if not movie.genre else None
                new_tmdb_id = source.tmdb_id if not movie.tmdb_id and source.tmdb_id not in taken else None
                if new_genre or new_tmdb_id:
                    movie.genre = new_genre or movie.genre
                    movie.tmdb_id = new_tmdb_id or movie.tmdb_id
                    to_update.append(movie)
            renamed = Movie.objects.filter(genre__contains="Children's")
            renamed_count = renamed.count()

            same_title = [
                f'#{movie_id} {title}'
                for movie_id, title, year in Movie.objects.filter(movielens_id__isnull=True).values_list(
                    'movie_id', 'title', 'release_year'
                )
                if (title.casefold(), year) in new_ids
            ]
            other_film = [
                f'#{movie.movie_id} {movie.title} (now {dataset[ml_id].title})'
                for ml_id, movie in existing.items()
                if not words_of(movie.title) & words_of(dataset[ml_id].title)
            ]
            not_in_dataset = Movie.objects.filter(movielens_id__isnull=False).exclude(movielens_id__in=dataset).count() - len(moved)

            if not options['dry_run']:
                Movie.objects.bulk_create(to_create.values(), batch_size=1000)
                Movie.objects.bulk_update(to_update, ['genre', 'tmdb_id'], batch_size=1000)
                Movie.objects.bulk_update(moved, ['movielens_id'], batch_size=1000)
                renamed.update(genre=Replace(F('genre'), Value("Children's"), Value('Children')))

        for items, meaning in (
            (without_year, 'movie(s) have no year in the title and were left out'),
            (same_title, 'existing movie(s) without a MovieLens ID have the same title and year as a new one, so the catalog lists both'),
            (other_film, 'existing movie(s) have a title unlike the one MovieLens has for their ID; please check them'),
        ):
            if items:
                self.stderr.write(self.style.WARNING(f'{len(items)} {meaning}: {shortened(items)}'))
        if not_in_dataset:
            self.stdout.write(
                f'{not_in_dataset} existing MovieLens movie(s) are not in this dataset. They stay in the catalog, '
                'but are not recommended.'
            )
        if moved:
            self.stdout.write(f'{len(moved)} existing movie(s) got the new ID that MovieLens gives them.')
        if renamed_count:
            self.stdout.write(f'Genre "Children\'s" renamed to "Children": {renamed_count} movie(s).')
        prefix = 'Dry run, nothing saved. ' if options['dry_run'] else ''
        self.stdout.write(self.style.SUCCESS(
            f'{prefix}Read {len(dataset)} movies: created {len(to_create)}, updated {len(to_update)}, '
            f'skipped {len(dataset) - len(to_create) - len({m.movie_id for m in to_update + moved})}.'
        ))
