from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db.models import F, Q
from django.utils import timezone

from apps.movies import tmdb
from apps.movies.models import TMDB_KEEP_DAYS, Movie

REFRESH_AFTER_DAYS = 150
BATCH = 200
WORKERS = 8
FIELDS = ('tmdb_poster_path', 'tmdb_overview', 'tmdb_trailer_key', 'tmdb_fetched_at')
NOTHING = dict.fromkeys(FIELDS)


def fetch(movie, key):
    try:
        return tmdb.get_film(movie.tmdb_id, key)
    except tmdb.TmdbKeyRefused:
        raise
    except tmdb.TmdbError:
        return None


class Command(BaseCommand):
    help = (
        'Get posters, descriptions and trailers from TMDB for the movies that have a TMDB ID. It needs TMDB_API_KEY. '
        'Can be stopped and run again: it continues with the movies that are missing, and renews what is older than '
        f'{REFRESH_AFTER_DAYS} days, because TMDB allows keeping its data for 6 months. Posters and descriptions '
        'that an admin entered are not changed.'
    )

    def add_arguments(self, parser):
        parser.add_argument('--limit', type=int, help='Get at most this many movies.')
        parser.add_argument('--if-key', action='store_true', help='Do nothing without a working key. For running at every start.')
        parser.add_argument('--remove', action='store_true', help='Remove everything that came from TMDB, except the IDs.')

    def handle(self, *args, **options):
        fetched = Movie.objects.filter(tmdb_fetched_at__isnull=False)
        if options['remove']:
            self.stdout.write(f'Removed the TMDB data of {fetched.update(**NOTHING)} movies.')
            return
        now = timezone.now()
        fetched.filter(tmdb_fetched_at__lt=now - timedelta(days=TMDB_KEEP_DAYS)).update(**NOTHING)

        key = settings.TMDB_API_KEY
        try:
            if not key:
                raise CommandError('There is no TMDB key yet. On Windows, double-click add-posters.cmd to enter it.')
            tmdb.check_key(key)
        except (CommandError, tmdb.TmdbError) as error:
            if options['if_key']:
                self.stdout.write(f'No posters were fetched. {error}')
                return
            raise CommandError(str(error)) from None

        due = Movie.objects.filter(tmdb_id__isnull=False).filter(
            Q(tmdb_fetched_at__isnull=True) | Q(tmdb_fetched_at__lt=now - timedelta(days=REFRESH_AFTER_DAYS))
        ).order_by(F('tmdb_fetched_at').asc(nulls_first=True), '-release_year', 'movie_id')
        movies = list(due.only('movie_id', 'tmdb_id')[:options['limit']])
        if not movies:
            self.stdout.write(self.style.SUCCESS('All movies with a TMDB ID are up to date.'))
            return
        self.stdout.write(f'Getting {len(movies)} movies from TMDB. You can stop with Ctrl+C and continue later.')
        done = posters = trailers = failed = 0
        pool = ThreadPoolExecutor(WORKERS)
        try:
            for start in range(0, len(movies), BATCH):
                batch = movies[start:start + BATCH]
                saved = []
                for movie, film in zip(batch, pool.map(lambda movie: fetch(movie, key), batch)):
                    if film is None:
                        failed += 1
                        continue
                    for field, value in film.items():
                        setattr(movie, field, value)
                    movie.tmdb_fetched_at = timezone.now()
                    saved.append(movie)
                if not saved:
                    raise CommandError('TMDB does not answer. What was fetched is saved; run this again later.')
                Movie.objects.bulk_update(saved, FIELDS)
                done += len(saved)
                posters += sum(bool(movie.tmdb_poster_path) for movie in saved)
                trailers += sum(bool(movie.tmdb_trailer_key) for movie in saved)
                self.stdout.write(f'{done} of {len(movies)}')
                self.stdout.flush()
        except tmdb.TmdbKeyRefused as error:
            raise CommandError(f'{error} What was fetched before is saved.') from None
        except KeyboardInterrupt:
            raise CommandError(f'Stopped. {done} movies are saved; run this again to continue.') from None
        finally:
            pool.shutdown(cancel_futures=True)
        self.stdout.write(self.style.SUCCESS(f'Done: {done} movies, {posters} with a poster and {trailers} with a trailer.'))
        if failed:
            self.stdout.write(f'{failed} movies got no answer. Run this again to try them once more.')
