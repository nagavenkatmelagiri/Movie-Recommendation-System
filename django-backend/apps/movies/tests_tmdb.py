import json
import tempfile
import urllib.error
import urllib.parse
from datetime import timedelta
from email.message import Message
from io import BytesIO, StringIO
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.core.management import CommandError, call_command
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from apps.movies import tmdb
from apps.movies.management.commands import add_tmdb_key, fetch_posters
from apps.movies.models import Movie

KEY = 'k' * 32


def video(key, site='YouTube', kind='Trailer', official=False):
    return {'key': key, 'site': site, 'type': kind, 'official': official}


class FakeTmdb:
    """Stands in for the internet. `films` maps a TMDB ID to an answer, an error code, or a list of these in turn."""

    def __init__(self, films, keys=(KEY,)):
        self.films, self.keys, self.requests = films, keys, []

    def __call__(self, request):
        self.requests.append(request)
        address = urllib.parse.urlsplit(request.full_url)
        given = urllib.parse.parse_qs(address.query).get('api_key', [''])[0] or (
            request.get_header('Authorization') or '').removeprefix('Bearer ')
        if given not in self.keys:
            answer = 401
        elif address.path == '/3/authentication':
            answer = {'success': True}
        else:
            answer = self.films.get(int(address.path.rsplit('/', 1)[1]), 404)
            if isinstance(answer, list):
                answer = answer.pop(0) if len(answer) > 1 else answer[0]
        if isinstance(answer, int):
            raise urllib.error.HTTPError(request.full_url, answer, 'x', Message(), BytesIO())
        if isinstance(answer, BaseException):
            raise answer
        return BytesIO(json.dumps(answer).encode())

    def film_requests(self):
        return [int(urllib.parse.urlsplit(r.full_url).path.rsplit('/', 1)[1]) for r in self.requests if '/movie/' in r.full_url]


class FakeInternet:
    def use(self, films=None, **options):
        fake = FakeTmdb(films or {}, **options)
        for patcher in (patch.object(tmdb, '_open', fake), patch.object(tmdb.time, 'sleep')):
            patcher.start()
            self.addCleanup(patcher.stop)
        return fake


class TmdbClientTests(FakeInternet, SimpleTestCase):
    def test_only_a_usable_poster_and_an_official_youtube_trailer_are_taken(self):
        self.use({1: {'poster_path': '/abc.jpg', 'overview': ' Text ', 'videos': {'results': [
            video('teaser-1234', kind='Teaser'), video('vimeo-12345', site='Vimeo'), video('"><script>'),
            video('fan-made-11'), video('official-11', official=True),
        ]}}, 2: {'poster_path': '//evil.example/x.jpg', 'overview': '', 'videos': {'results': []}}, 3: {'videos': [1]}})
        self.assertEqual(tmdb.get_film(1, KEY), {
            'tmdb_poster_path': '/abc.jpg', 'tmdb_overview': 'Text', 'tmdb_trailer_key': 'official-11',
        })
        nothing = {'tmdb_poster_path': None, 'tmdb_overview': None, 'tmdb_trailer_key': None}
        self.assertEqual(tmdb.get_film(2, KEY), nothing)
        self.assertEqual(tmdb.get_film(404, KEY), nothing)
        with self.assertRaises(tmdb.TmdbError):
            tmdb.get_film(3, KEY)

    def test_waits_and_tries_again_when_tmdb_is_busy(self):
        fake = self.use({1: [429, 503, urllib.error.URLError('down'), {'overview': 'At last'}]})
        self.assertEqual(tmdb.get_film(1, KEY)['tmdb_overview'], 'At last')
        self.assertEqual(len(fake.requests), 4)

    def test_both_kinds_of_key_work_and_errors_never_show_them(self):
        token = 'aaaaaaaaaa.bbbbbbbbbb.cccccccccc'
        fake = self.use({1: 500, 2: 400}, keys=(KEY, token))
        tmdb.check_key(KEY)
        tmdb.check_key(token)
        self.assertNotIn(token, fake.requests[-1].full_url)
        for film in (1, 2):
            with self.assertRaises(tmdb.TmdbError) as caught:
                tmdb.get_film(film, KEY)
            self.assertNotIn(KEY, str(caught.exception))
            self.assertIsNone(caught.exception.__cause__)
        for wrong in ('', 'none', 'w' * 32, 'has a space in the middle of it'):
            with self.assertRaises(tmdb.TmdbKeyRefused):
                tmdb.check_key(wrong)


@override_settings(TMDB_API_KEY=KEY)
class FetchPostersTests(FakeInternet, TestCase):
    FILM = {'poster_path': '/p.jpg', 'overview': 'From TMDB', 'videos': {'results': [video('trailer-key')]}}

    def run_command(self, *args):
        out = StringIO()
        call_command('fetch_posters', *args, stdout=out, no_color=True)
        self.assertNotIn(KEY, out.getvalue())
        return out.getvalue()

    def shown(self, movie):
        data = self.client.get(f'/movies/{movie.pk}').json()
        return data['posterUrl'], data['overview'], data['trailerKey']

    def test_shows_what_tmdb_has_and_keeps_what_an_admin_wrote(self):
        plain = Movie.objects.create(title='A', release_year=2000, tmdb_id=1)
        edited = Movie.objects.create(title='B', release_year=2000, tmdb_id=2, poster_url='https://x.example/own.jpg', overview='Own')
        unknown = Movie.objects.create(title='C', release_year=2000, tmdb_id=3)
        without_id = Movie.objects.create(title='D', release_year=2000)
        fake = self.use({1: self.FILM, 2: self.FILM})
        self.assertIn('Done: 3 movies, 2 with a poster and 2 with a trailer.', self.run_command())
        self.assertEqual(self.shown(plain), ('https://image.tmdb.org/t/p/w500/p.jpg', 'From TMDB', 'trailer-key'))
        self.assertEqual(self.shown(edited), ('https://x.example/own.jpg', 'Own', 'trailer-key'))
        for movie in (unknown, without_id):
            self.assertEqual(self.shown(movie), (None, None, None))
        edited.refresh_from_db()
        self.assertEqual((edited.poster_url, edited.overview), ('https://x.example/own.jpg', 'Own'))

        # Everything is there, so nothing is asked again
        self.assertIn('up to date', self.run_command())
        self.assertEqual(sorted(fake.film_requests()), [1, 2, 3])
        self.assertIn('of 3 movies', self.run_command('--remove'))
        self.assertEqual(self.shown(plain), (None, None, None))

    def test_continues_where_it_stopped(self):
        for number in range(1, 6):
            Movie.objects.create(title=str(number), release_year=2000, tmdb_id=number)
        fake = self.use({number: self.FILM for number in range(1, 6)} | {4: [503] * 5 + [self.FILM]})
        self.run_command('--limit', '2')
        self.assertEqual(Movie.objects.filter(tmdb_fetched_at__isnull=False).count(), 2)
        self.assertIn('1 movies got no answer', self.run_command())
        self.run_command()
        self.assertEqual(Movie.objects.filter(tmdb_poster_path='/p.jpg').count(), 5)
        self.assertEqual(fake.film_requests().count(1), 1)

    def test_stopping_keeps_every_film_that_was_fetched(self):
        for number in range(1, 8):
            Movie.objects.create(title=str(number), release_year=2000, tmdb_id=number)
        with patch.object(fetch_posters, 'WORKERS', 1), patch.object(fetch_posters, 'SAVE_EVERY', 2):
            self.use({number: self.FILM for number in range(1, 8)} | {6: KeyboardInterrupt()})
            with self.assertRaisesMessage(CommandError, 'Stopped. 5 movies are saved'):
                self.run_command()
        self.assertEqual(Movie.objects.filter(tmdb_poster_path='/p.jpg').count(), 5)

    def test_gives_up_when_tmdb_stops_answering(self):
        for number in range(1, 21):
            Movie.objects.create(title=str(number), release_year=2000, tmdb_id=number)
        with patch.object(fetch_posters, 'WORKERS', 1), patch.object(fetch_posters, 'GIVE_UP_AFTER', 3):
            self.use({1: self.FILM} | {number: 400 for number in range(2, 21)})
            with self.assertRaisesMessage(CommandError, 'does not answer'):
                self.run_command()
        self.assertEqual(Movie.objects.filter(tmdb_fetched_at__isnull=False).count(), 1)

    def test_old_data_is_renewed_and_never_shown_after_six_months(self):
        def movie(number, days):
            return Movie.objects.create(
                title=str(number), release_year=2000, tmdb_id=number, tmdb_poster_path='/old.jpg', tmdb_overview='Old',
                tmdb_fetched_at=timezone.now() - timedelta(days=days),
            )
        fresh, due, expired = movie(1, 100), movie(2, 160), movie(3, 181)
        self.assertEqual(self.shown(due)[1], 'Old')
        self.assertEqual(self.shown(expired), (None, None, None))
        fake = self.use({2: self.FILM, 3: 500})
        self.run_command()
        self.assertNotIn(1, fake.film_requests())
        self.assertEqual([self.shown(m)[1] for m in (fresh, due, expired)], ['Old', 'From TMDB', None])
        expired.refresh_from_db()
        self.assertEqual((expired.tmdb_poster_path, expired.tmdb_overview), (None, None))

    def test_without_a_working_key_or_connection_it_says_what_to_do(self):
        Movie.objects.create(title='A', release_year=2000, tmdb_id=1)
        self.use({1: 503})
        with self.assertRaisesMessage(CommandError, 'does not answer'):
            self.run_command()
        for key, text in (('', 'add-posters.cmd'), ('w' * 32, 'does not accept'), ('none', 'does not look like')):
            with override_settings(TMDB_API_KEY=key):
                with self.assertRaisesMessage(CommandError, text):
                    self.run_command()
                self.assertIn(text, self.run_command('--if-key'))


@override_settings(TMDB_API_KEY='')
class AddTmdbKeyTests(FakeInternet, TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.env = self.folder / '.env'
        for patcher in (
            patch.object(add_tmdb_key.Command, 'env_file', self.env),
            patch.object(add_tmdb_key, 'DEFAULT_DATASET_DIR', self.folder),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        Movie.objects.create(title='A', release_year=2000, tmdb_id=1)

    def run_command(self, *typed):
        out = StringIO()
        # The command sets the key for the rest of its run; here that must end with it
        with override_settings(TMDB_API_KEY=settings.TMDB_API_KEY), patch.object(
            add_tmdb_key, 'getpass', side_effect=typed
        ) as asked:
            try:
                call_command('add_tmdb_key', stdout=out, no_color=True)
            finally:
                self.assertNotIn(KEY, out.getvalue())
        return out.getvalue(), asked.call_count

    def test_saves_a_working_key_and_changes_nothing_else(self):
        self.use({1: FetchPostersTests.FILM})
        for before, after in (
            (b'A=1\r\nSECRET="x=y"\r\n', b'A=1\r\nSECRET="x=y"\r\nTMDB_API_KEY=%s\r\n'),
            (b'A=1\nB=2', b'A=1\nB=2\nTMDB_API_KEY=%s\n'),
            (b'A=1\nTMDB_API_KEY=\nB=2\n', b'A=1\nTMDB_API_KEY=%s\nB=2\n'),
        ):
            self.env.write_bytes(before)
            out, _ = self.run_command('w' * 32, f' {KEY} ')
            self.assertIn('The key works', out)
            self.assertEqual(self.env.read_bytes(), after % KEY.encode())
        self.assertEqual([p.name for p in self.folder.iterdir()], ['.env'])
        self.assertEqual(Movie.objects.get().tmdb_poster_path, '/p.jpg')

    def test_wrong_keys_and_stopping_save_nothing(self):
        self.use()
        self.env.write_bytes(b'A=1\n')
        with self.assertRaisesMessage(CommandError, 'No working key'):
            self.run_command('', 'w' * 32, 'x')
        with self.assertRaisesMessage(CommandError, 'Nothing was saved'):
            self.run_command(KeyboardInterrupt)
        self.assertEqual(self.env.read_bytes(), b'A=1\n')

    def test_a_saved_key_is_used_without_asking(self):
        self.use({1: FetchPostersTests.FILM})
        with override_settings(TMDB_API_KEY=KEY):
            out, asked = self.run_command()
        self.assertEqual(asked, 0)
        self.assertIn('Done: 1 movies', out)
