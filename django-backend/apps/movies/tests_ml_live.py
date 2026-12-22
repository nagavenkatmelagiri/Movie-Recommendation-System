"""
Runs Django against a real FastAPI recommendation service process on a small synthetic dataset.

The service has its own Python packages. Point ML_TEST_PYTHON at the Python that has
ml-recommendation/requirements.txt installed; otherwise ml-recommendation/venv or the
Python this virtual environment was made from is used.
"""
import os
import random
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from io import StringIO
from pathlib import Path

from django.conf import settings
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.movies.ml_client import check_ml_service_health
from apps.movies.models import Movie
from apps.ratings.models import Rating

ML_DIR = Path(os.environ.get('ML_TEST_SERVICE_DIR') or settings.BASE_DIR.parent / 'ml-recommendation')
KEY = 'live-test-key'
MOVIES = 1500
GENRES = ('Action', 'Comedy', 'Drama', 'Sci-Fi', 'Thriller', 'Romance')


def _ml_python():
    scripts = 'Scripts/python.exe' if os.name == 'nt' else 'bin/python'
    base = 'python.exe' if os.name == 'nt' else 'bin/python3'
    for candidate in (os.environ.get('ML_TEST_PYTHON'), ML_DIR / 'venv' / scripts, Path(sys.base_prefix) / base):
        if candidate and Path(candidate).is_file():
            found = subprocess.run([str(candidate), '-c', 'import fastapi, uvicorn, sklearn, pandas'], capture_output=True)
            if found.returncode == 0:
                return str(candidate)
    raise RuntimeError(
        'No Python with the recommendation service packages was found. '
        'Install ml-recommendation/requirements.txt and set ML_TEST_PYTHON to that Python.'
    )


def _write_dataset(folder):
    rng = random.Random(3)
    movies = [(i, f'Film {i} ({1950 + i % 50})', '|'.join(rng.sample(GENRES, 2))) for i in range(1, MOVIES + 1)]
    (folder / 'movies.csv').write_text('movieId,title,genres\n' + ''.join(f'{i},{t},{g}\n' for i, t, g in movies))
    with (folder / 'ratings.csv').open('w') as out:
        out.write('userId,movieId,rating\n')
        for user in range(1, 301):
            for movie in rng.sample(range(1, MOVIES + 1), 100):
                out.write(f'{user},{movie},{rng.randint(1, 10) / 2}\n')
    return movies


class LiveMLServiceTests(APITestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.movies = _write_dataset(Path(folder.name))
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        python = _ml_python()
        cls.url = f'http://127.0.0.1:{port}'
        cls.process = subprocess.Popen(
            [python, '-m', 'uvicorn', 'api.app:app', '--host', '127.0.0.1', '--port', str(port), '--log-level', 'warning'],
            cwd=ML_DIR,
            env={**os.environ, 'ML_SERVICE_API_KEY': KEY, 'ML_DATASET_DIR': folder.name, 'ML_LOAD_ON_STARTUP': 'true'},
        )
        cls.addClassCleanup(cls.process.wait)
        cls.addClassCleanup(cls.process.kill)
        deadline = time.monotonic() + 60
        while True:
            try:
                urllib.request.urlopen(f'{cls.url}/health', timeout=1).close()
                break
            except OSError:
                if cls.process.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError('The recommendation service did not start.')
                time.sleep(0.05)

    def setUp(self):
        cache.clear()
        # The same 5 second limit Django uses by default
        live = override_settings(ML_SERVICE_BASE_URL=self.url, ML_SERVICE_API_KEY=KEY, ML_SERVICE_TIMEOUT_SECONDS=5.0)
        live.enable()
        self.addCleanup(live.disable)
        Movie.objects.bulk_create(
            Movie(title=t, genre=g, release_year=int(t[-5:-1]), movielens_id=i) for i, t, g in self.movies
        )
        self.user = User.objects.create_user(email='live@example.com', password='StrongPass!2026', name='Live')
        self.client.force_authenticate(self.user)

    def _wait_until_ready(self):
        deadline = time.monotonic() + 60
        while check_ml_service_health() != 'ready':
            self.assertLess(time.monotonic(), deadline, 'The model never became ready.')
            time.sleep(0.05)

    def _rate(self, count):
        movies = Movie.objects.order_by('movielens_id')[:count]
        Rating.objects.bulk_create(Rating(user=self.user, movie=m, score=5) for m in movies)

    def test_1_a_request_during_startup_answers_or_says_warming_up(self):
        self._rate(3)
        resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertIn(resp.status_code, (200, 503))
        if resp.status_code == 503:
            self.assertIn('warming up', resp.data['detail'])
        self._wait_until_ready()
        self.assertEqual(self.client.get(f'/ml/{self.user.user_id}').status_code, 200)

    def test_2_a_user_with_1000_ratings_gets_new_movies_within_the_time_limit(self):
        self._wait_until_ready()
        self._rate(1000)
        resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 10)
        self.assertTrue(all(item['movielensId'] > 1000 for item in resp.data))

    def test_4_the_catalog_can_be_imported_from_the_service(self):
        self._wait_until_ready()
        Movie.objects.filter(movielens_id__gt=10).delete()
        call_command('import_movielens', '--from-ml-service', stdout=StringIO())
        self.assertEqual(
            list(Movie.objects.order_by('movielens_id').values_list('movielens_id', 'title', 'genre')), self.movies)

    def test_3_mood_search_and_title_search(self):
        self._wait_until_ready()
        mood = self.client.post('/ml/ai-recommend', {'prompt': 'sci-fi thriller', 'top_n': 5}, format='json')
        self.assertEqual(mood.status_code, 200)
        self.assertEqual(len(mood.data), 5)
        self.assertGreater(mood.data[0]['matchScore'], 0)
        found = self.client.get('/ml/search?query=Film 77 ')
        self.assertIn('Film 77 (1977)', [item['title'] for item in found.data])
