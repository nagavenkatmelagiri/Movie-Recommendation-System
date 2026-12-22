import hashlib
import io
import tempfile
import zipfile
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.core.management import CommandError, call_command
from django.test import TestCase

from apps.accounts.models import User
from apps.movies.models import Movie
from apps.ratings.models import Rating

MOVIES = (
    "1::Toy Story (1995)::Animation|Children's|Comedy\n"
    '73::Misérables, Les (1995)::Drama|Musical\n'
    '3845::And God Created Woman (Et Dieu&#8230;Créa la Femme) (1956)::Drama\n'
)


class ImportMovieLensTests(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.write(MOVIES)

    def write(self, text):
        (self.folder / 'movies.dat').write_bytes(text.encode('latin-1'))

    def run_import(self, *args):
        out, err = StringIO(), StringIO()
        call_command('import_movielens', '--path', str(self.folder), *args, stdout=out, stderr=err, no_color=True)
        return out.getvalue(), err.getvalue()

    def test_creates_movies_with_correct_encoding_and_nothing_invented(self):
        (self.folder / 'ratings.dat').write_text('1::1::5::978300760\n')
        (self.folder / 'users.dat').write_text('1::F::1::10::48067\n')
        out, _ = self.run_import()
        self.assertIn('created 3, updated 0, skipped 0', out)

        movie = Movie.objects.get(movielens_id=73)
        self.assertEqual((movie.title, movie.release_year, movie.genre), ('Misérables, Les (1995)', 1995, 'Drama|Musical'))
        self.assertEqual(Movie.objects.get(movielens_id=3845).title, 'And God Created Woman (Et Dieu…Créa la Femme) (1956)')
        for movie in Movie.objects.all():
            self.assertEqual((movie.overview, movie.poster_url, movie.tmdb_id), (None, None, None))
        self.assertFalse(User.objects.exists())
        self.assertFalse(Rating.objects.exists())

    def test_rerun_adds_nothing_and_keeps_admin_edits_and_other_movies(self):
        self.run_import()
        Movie.objects.filter(movielens_id=1).update(title='Toy Story', genre='Family', overview='Edited', release_year=1996)
        Movie.objects.filter(movielens_id=73).update(genre=None)
        own = Movie.objects.create(title='Local Film', release_year=2024)
        before = {m.movie_id: m for m in Movie.objects.all()}

        out, _ = self.run_import()

        self.assertIn('created 0, updated 1, skipped 2', out)
        self.assertEqual(Movie.objects.count(), 4)
        self.assertEqual(set(before), set(Movie.objects.values_list('movie_id', flat=True)))
        edited = Movie.objects.get(movielens_id=1)
        self.assertEqual((edited.title, edited.genre, edited.overview, edited.release_year), ('Toy Story', 'Family', 'Edited', 1996))
        self.assertEqual(Movie.objects.get(movielens_id=73).genre, 'Drama|Musical')
        own.refresh_from_db()
        self.assertIsNone(own.movielens_id)

    def test_dry_run_saves_nothing(self):
        out, _ = self.run_import('--dry-run')
        self.assertIn('Dry run', out)
        self.assertIn('created 3', out)
        self.assertFalse(Movie.objects.exists())

    def test_reports_existing_movie_with_same_title_but_no_movielens_id(self):
        Movie.objects.create(title='Toy Story (1995)', release_year=1995)
        _, err = self.run_import('--dry-run')
        self.assertIn('Toy Story (1995)', err)

    def test_missing_or_malformed_dataset_fails_clearly_and_saves_nothing(self):
        with self.assertRaisesMessage(CommandError, 'MovieLens file not found'):
            call_command('import_movielens', '--path', str(self.folder / 'nowhere'))
        for bad in ('4::No Year::Drama\n', 'x::Bad ID (1995)::Drama\n', '4::Too Few (1995)\n', '1::Twice (1995)::Drama\n'):
            self.write(MOVIES + bad)
            with self.subTest(bad), self.assertRaisesMessage(CommandError, 'line 4'):
                self.run_import()
        self.write('')
        with self.assertRaisesMessage(CommandError, 'contains no movies'):
            self.run_import()
        self.assertFalse(Movie.objects.exists())

    def test_failure_part_way_rolls_everything_back(self):
        Movie.objects.create(title='Toy Story (1995)', release_year=1995, movielens_id=1)
        with patch.object(Movie.objects, 'bulk_update', side_effect=RuntimeError('stop')):
            with self.assertRaises(RuntimeError):
                self.run_import()
        self.assertEqual(Movie.objects.count(), 1)

    def test_download_keeps_only_a_verified_archive(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('ml-1m/movies.dat', MOVIES.encode('latin-1'))
        module = 'apps.movies.management.commands.import_movielens'

        def run(data):
            with patch(f'{module}.urllib.request.urlopen', return_value=io.BytesIO(data)) as urlopen:
                call_command('import_movielens', '--download', '--if-empty', stdout=StringIO())
            return urlopen.call_count

        with self.assertRaisesMessage(CommandError, 'not the expected'):
            run(buffer.getvalue())
        self.assertEqual(Movie.objects.count(), 0)
        with patch(f'{module}.DOWNLOAD_SHA256', hashlib.sha256(buffer.getvalue()).hexdigest()):
            self.assertEqual(run(buffer.getvalue()), 1)
            self.assertEqual(Movie.objects.count(), 3)
            # Later starts download nothing and do not bring back a movie that an admin deleted
            Movie.objects.first().delete()
            self.assertEqual(run(buffer.getvalue()), 0)
        self.assertEqual(Movie.objects.count(), 2)

    def test_failed_download_is_a_clear_error(self):
        with patch('urllib.request.urlopen', side_effect=OSError('no network')):
            with self.assertRaisesMessage(CommandError, 'could not be downloaded'):
                call_command('import_movielens', '--download')
