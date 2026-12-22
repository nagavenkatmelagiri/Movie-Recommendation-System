import json
import tempfile
from io import BytesIO, StringIO
from pathlib import Path
from unittest.mock import patch

from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings

from apps.accounts.models import User
from apps.movies.models import Movie
from apps.ratings.models import Rating

MOVIES = (
    'movieId,title,genres\n'
    '1,Toy Story (1995),Adventure|Animation|Children|Comedy\n'
    '73,"Misérables, Les (1995)",Drama|War\n'
    '152711,"Seoul Station (서울역) ""Seoulyeok"" (2016)",(no genres listed)\n'
)


class ImportMovieLensTests(TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.write(MOVIES)

    def write(self, text):
        (self.folder / 'movies.csv').write_text(text, encoding='utf-8', newline='')

    def run_import(self, *args):
        out, err = StringIO(), StringIO()
        call_command('import_movielens', '--path', str(self.folder), *args, stdout=out, stderr=err, no_color=True)
        return out.getvalue(), err.getvalue()

    def test_creates_movies_with_correct_encoding_and_nothing_invented(self):
        (self.folder / 'ratings.csv').write_text('userId,movieId,rating\n1,1,4.5\n')
        out, _ = self.run_import()
        self.assertIn('created 3, updated 0, skipped 0', out)

        movie = Movie.objects.get(movielens_id=73)
        self.assertEqual((movie.title, movie.release_year, movie.genre), ('Misérables, Les (1995)', 1995, 'Drama|War'))
        korean = Movie.objects.get(movielens_id=152711)
        self.assertEqual((korean.title, korean.genre), ('Seoul Station (서울역) "Seoulyeok" (2016)', None))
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
        self.assertEqual(Movie.objects.get(movielens_id=73).genre, 'Drama|War')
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
        too_long = f'4,{"x" * 250} (1995),Drama\n'
        for bad in ('x,Bad ID (1995),Drama\n', '4,,Drama\n', '4,Too Few (1995)\n', '1,Twice (1995),Drama\n', too_long):
            self.write(MOVIES + bad)
            with self.subTest(bad), self.assertRaisesMessage(CommandError, 'line 5'):
                self.run_import()
        for text, message in (('movieId,title,genres\n', 'contains no movies'), ('1::Heat (1995)::Crime\n', 'not a MovieLens')):
            self.write(text)
            with self.assertRaisesMessage(CommandError, message):
                self.run_import()
        self.assertFalse(Movie.objects.exists())

    def test_failure_part_way_rolls_everything_back(self):
        Movie.objects.create(title='Toy Story (1995)', release_year=1995, movielens_id=1)
        with patch.object(Movie.objects, 'bulk_update', side_effect=RuntimeError('stop')):
            with self.assertRaises(RuntimeError):
                self.run_import()
        self.assertEqual(Movie.objects.count(), 1)

    def test_movies_without_a_year_are_left_out_and_named(self):
        self.write(MOVIES + '171749,Death Note: Desu nôto (2006–2007),Animation\n122888,Ben-hur,Drama\n')
        out, err = self.run_import()
        self.assertIn('created 3', out)
        self.assertIn('2 movie(s) have no year', err)
        self.assertIn('Ben-hur', err)

    def test_moving_from_an_older_dataset_keeps_everything_people_added(self):
        user = User.objects.create_user(email='old@example.com', password='StrongPass!2026', name='Old')
        toy = Movie.objects.create(title='Toy Story (1995)', genre="Animation|Children's|Comedy", release_year=1995, movielens_id=1)
        gone = Movie.objects.create(title='Aladdin and the King of Thieves (1996)', genre="Children's", release_year=1996, movielens_id=99)
        changed = Movie.objects.create(title='Clubland (1998)', genre='Drama', release_year=1998, movielens_id=73)
        moved = Movie.objects.create(title='Seoul Station (서울역) "Seoulyeok" (2016)', release_year=2016, movielens_id=98)
        for movie in (toy, gone, moved):
            Rating.objects.create(user=user, movie=movie, score=5)

        dry, _ = self.run_import('--dry-run')
        self.assertEqual(Movie.objects.get(pk=moved.pk).movielens_id, 98)
        self.assertEqual(Movie.objects.get(pk=toy.pk).genre, "Animation|Children's|Comedy")
        out, err = self.run_import()

        self.assertIn('created 0', dry)
        self.assertIn('created 0', out)
        self.assertIn('1 existing movie(s) got the new ID', out)
        self.assertIn('1 existing MovieLens movie(s) are not in this dataset', out)
        self.assertIn('Clubland (1998) (now Misérables, Les (1995))', err)
        toy.refresh_from_db(), gone.refresh_from_db(), changed.refresh_from_db(), moved.refresh_from_db()
        self.assertEqual(moved.movielens_id, 152711)
        self.assertEqual((toy.genre, gone.genre), ('Animation|Children|Comedy', 'Children'))
        self.assertEqual(changed.title, 'Clubland (1998)')
        self.assertEqual(set(Rating.objects.values_list('movie_id', flat=True)), {toy.pk, gone.pk, moved.pk})

    @override_settings(ML_SERVICE_BASE_URL='http://ml.test', ML_SERVICE_API_KEY='key')
    def test_tmdb_ids_are_filled_in_once_and_never_taken_from_another_movie(self):
        self.run_import()
        own = Movie.objects.create(title='Local Film', release_year=2024, tmdb_id=50)
        Movie.objects.filter(movielens_id=73).update(tmdb_id=7)
        self.write(
            'movieId,title,genres,tmdbId\n1,Toy Story (1995),Comedy,862\n73,"Misérables, Les (1995)",Drama,8\n'
            '80,Same (2001),Drama,862\n81,Taken (2002),Drama,50\n82,None (2003),Drama,\n83,New (2004),Drama,99\n'
        )
        out, _ = self.run_import()
        self.assertIn('created 4, updated 1, skipped 1', out)
        ids = dict(Movie.objects.filter(movielens_id__isnull=False).values_list('movielens_id', 'tmdb_id'))
        self.assertEqual(ids, {1: 862, 73: 7, 80: None, 81: None, 82: None, 83: 99, 152711: None})
        own.refresh_from_db()
        self.assertEqual(own.tmdb_id, 50)
        self.assertIn('created 0, updated 0, skipped 6', self.run_import()[0])

        self.write('movieId,title,genres,tmdbId\n1,Toy Story (1995),Comedy,8.5\n')
        with self.assertRaisesMessage(CommandError, 'TMDB ID'):
            self.run_import()

    def test_import_from_the_recommendation_service(self):
        def run(payload):
            answer = BytesIO(payload if isinstance(payload, bytes) else json.dumps(payload).encode())
            with patch('apps.movies.ml_client.urllib.request.urlopen', return_value=answer) as urlopen:
                call_command('import_movielens', '--from-ml-service', '--if-empty', stdout=StringIO())
            return urlopen.call_count

        movie = {'movieId': 1, 'title': 'Toy Story (1995)', 'genres': ['Animation', 'Children'], 'averageRating': 3.9}
        for bad in (b'<html>', {'detail': 'x'}, [{**movie, 'movieId': '1'}], [{**movie, 'genres': None}], []):
            with self.subTest(bad), self.assertRaises(CommandError):
                run(bad)
        self.assertFalse(Movie.objects.exists())
        self.assertEqual(run([movie, {'movieId': 2, 'title': 'Film (2023)', 'genres': []}]), 1)
        self.assertEqual(list(Movie.objects.order_by('movielens_id').values_list('genre', flat=True)), ['Animation|Children', None])
        # Later starts ask for nothing and do not bring back a movie that an admin deleted
        Movie.objects.first().delete()
        self.assertEqual(run([movie]), 0)
        self.assertEqual(Movie.objects.count(), 1)

        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=OSError('no network')):
            with self.assertRaisesMessage(CommandError, 'could not be read from the recommendation service'):
                call_command('import_movielens', '--from-ml-service')
