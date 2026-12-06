import io
import json
import socket
import urllib.error
from unittest.mock import patch

from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.movies.ml_client import (
    _validate_ml_items,
    ai_recommend,
    get_recommendations,
    search_movies,
)
from apps.movies.models import Movie

TEST_ML_BASE_URL = 'http://127.0.0.1:8001'
TEST_ML_SECRET = 'super-secret-internal-ml-key-do-not-leak'


class _FakeHTTPResponse:
    def __init__(self, payload_bytes: bytes, status: int = 200):
        self._payload = payload_bytes
        self.status = status

    def read(self):
        return self._payload

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


@override_settings(
    ML_SERVICE_BASE_URL=TEST_ML_BASE_URL,
    ML_SERVICE_API_KEY=TEST_ML_SECRET,
    ML_SERVICE_TIMEOUT_SECONDS=3.0,
)
class DjangoMLIntegrationTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            email='ml_user@example.com',
            password='StrongPass!2026',
            name='ML User',
        )
        self.other_user = User.objects.create_user(
            email='ml_other@example.com',
            password='StrongPass!2026',
            name='Other User',
        )
        self.admin = User.objects.create_superuser(
            email='ml_admin@example.com',
            password='StrongPass!2026',
            name='ML Admin',
        )
        self.movie_1 = Movie.objects.create(
            title='Toy Story (1995)',
            genre="Animation|Children's|Comedy",
            release_year=1995,
            movielens_id=101,
            poster_url='/toy.jpg',
        )
        self.movie_2 = Movie.objects.create(
            title='Blade Runner (1982)',
            genre='Sci-Fi|Thriller',
            release_year=1982,
            movielens_id=202,
        )

    def _auth_as(self, email: str):
        resp = self.client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        self.assertEqual(resp.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_unauthenticated_ml_endpoints_rejected(self):
        self.assertEqual(self.client.get(f'/ml/{self.user.user_id}').status_code, 401)
        self.assertEqual(self.client.get('/ml/search?query=Toy').status_code, 401)
        self.assertEqual(self.client.post('/ml/ai-recommend', {'prompt': 'sci-fi'}, format='json').status_code, 401)

    def test_personalized_recommendations_ownership_and_admin_access(self):
        self._auth_as('ml_user@example.com')

        # Mismatched user ID rejected
        forbidden = self.client.get(f'/ml/{self.other_user.user_id}')
        self.assertEqual(forbidden.status_code, 403)

        # Invalid user ID rejected
        self.assertEqual(self.client.get('/ml/0').status_code, 400)

        # Own user ID succeeds and sends X-ML-Service-Key
        upstream_payload = [
            {'movieId': 202, 'title': 'Blade Runner (1982)', 'genres': ['Sci-Fi', 'Thriller'], 'releaseYear': 1982, 'averageRating': 4.5},
            {'movieId': 101, 'title': 'Toy Story (1995)', 'genres': ['Animation'], 'releaseYear': 1995, 'averageRating': 4.2},
        ]
        captured_headers = {}

        def fake_urlopen(req, timeout=None):
            captured_headers.update(dict(req.header_items()))
            self.assertEqual(req.full_url, f'{TEST_ML_BASE_URL}/recommend/{self.user.user_id}')
            self.assertEqual(timeout, 3.0)
            return _FakeHTTPResponse(json.dumps(upstream_payload).encode('utf-8'))

        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=fake_urlopen):
            resp = self.client.get(f'/ml/{self.user.user_id}')

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(captured_headers.get('X-ml-service-key'), TEST_ML_SECRET)
        # Preserves FastAPI order (202 -> movie_2 first, 101 -> movie_1 second) and uses Django movieId
        self.assertEqual([m['movieId'] for m in resp.data], [self.movie_2.movie_id, self.movie_1.movie_id])
        self.assertEqual(resp.data[1]['posterUrl'], '/toy.jpg')
        self.assertNotIn(TEST_ML_SECRET, json.dumps(resp.data))

        # Admin can access another user's recommendations
        self._auth_as('ml_admin@example.com')
        with patch('apps.movies.ml_client.urllib.request.urlopen', return_value=_FakeHTTPResponse(b'[]')):
            admin_resp = self.client.get(f'/api/ml/{self.user.user_id}/')
        self.assertEqual(admin_resp.status_code, 200)
        self.assertEqual(admin_resp.data, [])

    def test_unknown_and_deleted_movie_ids_filtered_safely_in_bulk(self):
        self._auth_as('ml_user@example.com')
        upstream_payload = [
            {'movieId': 999999, 'title': 'Fabricated Movie', 'genres': ['Drama'], 'releaseYear': 2025, 'averageRating': 5.0},
            {'movieId': 101, 'title': 'Toy Story (1995)', 'genres': ['Comedy'], 'releaseYear': 1995, 'averageRating': 4.1},
        ]
        with patch(
            'apps.movies.ml_client.urllib.request.urlopen',
            return_value=_FakeHTTPResponse(json.dumps(upstream_payload).encode('utf-8')),
        ):
            with self.assertNumQueries(2):  # auth user + single bulk movies query (no N+1)
                resp = self.client.get(f'/ml/{self.user.user_id}')

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]['movieId'], self.movie_1.movie_id)
        self.assertEqual(resp.data[0]['title'], 'Toy Story (1995)')

    def test_ml_search_validation_and_forwarding(self):
        self._auth_as('ml_user@example.com')

        self.assertEqual(self.client.get('/ml/search').status_code, 400)
        self.assertEqual(self.client.get('/ml/search?query=%20%20').status_code, 400)
        self.assertEqual(self.client.get(f"/ml/search?query={'x' * 201}").status_code, 400)
        self.assertEqual(self.client.get('/ml/search?query=Toy&limit=0').status_code, 400)
        self.assertEqual(self.client.get('/ml/search?query=Toy&limit=abc').status_code, 400)

        upstream_payload = [
            {'movieId': 101, 'title': 'Toy Story (1995)', 'genres': ['Comedy'], 'releaseYear': 1995, 'averageRating': 4.2}
        ]

        def fake_urlopen(req, timeout=None):
            self.assertIn('/search?q=Toy&limit=10', req.full_url)
            self.assertEqual(dict(req.header_items()).get('X-ml-service-key'), TEST_ML_SECRET)
            return _FakeHTTPResponse(json.dumps(upstream_payload).encode('utf-8'))

        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=fake_urlopen):
            resp = self.client.get('/ml/search?query=Toy&limit=10')

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]['movieId'], self.movie_1.movie_id)

    def test_ai_recommend_validation_enrichment_and_contract(self):
        self._auth_as('ml_user@example.com')

        self.assertEqual(self.client.post('/ml/ai-recommend', {}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/ml/ai-recommend', {'prompt': '   '}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/ml/ai-recommend', {'prompt': 'a' * 501}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/ml/ai-recommend', {'prompt': 'sci-fi', 'top_n': True}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/ml/ai-recommend', {'prompt': 'sci-fi', 'top_n': 0}, format='json').status_code, 400)

        upstream_payload = [
            {
                'movieId': 202,
                'title': 'Blade Runner (1982)',
                'genres': ['Sci-Fi', 'Thriller'],
                'releaseYear': 1982,
                'averageRating': 4.5,
                'matchScore': 96,
                'rationale': 'Matches your vibe: "sci-fi"',
            }
        ]

        def fake_urlopen(req, timeout=None):
            self.assertEqual(req.full_url, f'{TEST_ML_BASE_URL}/ai-recommend')
            sent = json.loads(req.data.decode('utf-8'))
            self.assertEqual(sent, {'prompt': 'sci-fi', 'top_n': 5})
            return _FakeHTTPResponse(json.dumps(upstream_payload).encode('utf-8'))

        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=fake_urlopen):
            resp = self.client.post(
                '/api/ml/ai-recommend/',
                {'prompt': 'sci-fi', 'top_n': 5, 'userId': 9999},
                format='json',
            )

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]['movieId'], self.movie_2.movie_id)
        self.assertEqual(resp.data[0]['matchScore'], 96)
        self.assertEqual(resp.data[0]['rationale'], 'Matches your vibe: "sci-fi"')

    def test_upstream_failure_mappings_and_no_secret_leakage(self):
        self._auth_as('ml_user@example.com')

        # 1. Upstream 4xx -> 502
        http_400 = urllib.error.HTTPError(
            url=f'{TEST_ML_BASE_URL}/recommend/1',
            code=401,
            msg='Unauthorized',
            hdrs={},
            fp=io.BytesIO(b'{"detail":"secret key error"}'),
        )
        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=http_400):
            resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 502)
        self.assertNotIn(TEST_ML_SECRET, json.dumps(resp.data))
        self.assertNotIn(TEST_ML_BASE_URL, json.dumps(resp.data))

        # 2. Upstream 5xx -> 503
        http_503 = urllib.error.HTTPError(
            url=f'{TEST_ML_BASE_URL}/recommend/1',
            code=503,
            msg='Service Unavailable',
            hdrs={},
            fp=io.BytesIO(b'{"detail":"model missing at /internal/path"}'),
        )
        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=http_503):
            resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 503)
        self.assertNotIn('/internal/path', json.dumps(resp.data))

        # 3. Connection failure -> 503
        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=urllib.error.URLError('Connection refused')):
            resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 503)

        # 4. Timeout -> 504
        with patch('apps.movies.ml_client.urllib.request.urlopen', side_effect=socket.timeout('timed out')):
            resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 504)

        # 5. Invalid JSON -> 502
        with patch('apps.movies.ml_client.urllib.request.urlopen', return_value=_FakeHTTPResponse(b'not-json')):
            resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 502)

        # 6. Invalid schema -> 502
        with patch(
            'apps.movies.ml_client.urllib.request.urlopen',
            return_value=_FakeHTTPResponse(json.dumps([{'movieId': True}]).encode('utf-8')),
        ):
            resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 502)

    @override_settings(ML_SERVICE_BASE_URL='', ML_SERVICE_API_KEY='')
    def test_missing_ml_configuration_returns_503(self):
        self._auth_as('ml_user@example.com')
        resp = self.client.get(f'/ml/{self.user.user_id}')
        self.assertEqual(resp.status_code, 503)

    def test_client_fastapi_schema_contract_compatibility(self):
        # Verify _validate_ml_items accepts exact FastAPI output shapes from hybrid_recommend, search_movies, recommend_by_prompt
        fastapi_recommend_sample = [
            {'movieId': 1, 'title': 'Toy Story (1995)', 'genres': ['Animation'], 'releaseYear': 1995, 'averageRating': 4.1}
        ]
        fastapi_ai_sample = [
            {
                'movieId': 2,
                'title': 'Blade Runner (1982)',
                'genres': ['Sci-Fi'],
                'releaseYear': 1982,
                'averageRating': 4.5,
                'matchScore': 95,
                'rationale': 'Matches your vibe: "sci-fi"',
            }
        ]
        self.assertEqual(_validate_ml_items(fastapi_recommend_sample), [{'movieId': 1}])
        self.assertEqual(
            _validate_ml_items(fastapi_ai_sample),
            [{'movieId': 2, 'matchScore': 95, 'rationale': 'Matches your vibe: "sci-fi"'}],
        )

        # Verify client functions call expected FastAPI paths
        with patch('apps.movies.ml_client.urllib.request.urlopen', return_value=_FakeHTTPResponse(b'[]')) as mock_open:
            self.assertEqual(get_recommendations(7), [])
            self.assertTrue(mock_open.call_args[0][0].full_url.endswith('/recommend/7'))

            self.assertEqual(search_movies('heat', limit=15), [])
            self.assertIn('/search?q=heat&limit=15', mock_open.call_args[0][0].full_url)

            self.assertEqual(ai_recommend('noir', top_n=4), [])
            self.assertTrue(mock_open.call_args[0][0].full_url.endswith('/ai-recommend'))
