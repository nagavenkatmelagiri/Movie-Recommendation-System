from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import transaction
from django.db.utils import IntegrityError
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import UserRole
from apps.chat.models import ChatMessage
from apps.movies.models import Movie
from apps.ratings.models import Rating
from apps.watchlist.models import Watchlist

User = get_user_model()


class MovieModelTests(TestCase):
    def test_movie_creation(self):
        m = Movie.objects.create(
            title='Inception',
            genre='Sci-Fi',
            release_year=2010,
            overview='A thief who steals corporate secrets through dream-sharing technology.',
            poster_url='https://example.com/inception.jpg',
        )
        self.assertIsNotNone(m.movie_id)
        self.assertEqual(str(m), 'Inception (2010)')

    def test_movie_genre_can_be_null(self):
        m = Movie.objects.create(title='Untitled Genre Movie', genre=None, release_year=2024)
        self.assertIsNone(m.genre)
        self.assertEqual(m.title, 'Untitled Genre Movie')

    def test_movie_relative_tmdb_poster_path(self):
        m = Movie.objects.create(
            title='TMDB Movie',
            genre='Action',
            release_year=2023,
            poster_url='/kqjL17yufvn9OVLyXYpvtyrFfak.jpg',
        )
        m.full_clean()
        self.assertEqual(m.poster_url, '/kqjL17yufvn9OVLyXYpvtyrFfak.jpg')

    def test_external_ids_can_be_null_for_multiple_movies(self):
        m1 = Movie.objects.create(title='Movie A', genre='Action', release_year=2020, movielens_id=None, tmdb_id=None)
        m2 = Movie.objects.create(title='Movie B', genre='Comedy', release_year=2021, movielens_id=None, tmdb_id=None)
        self.assertIsNone(m1.movielens_id)
        self.assertIsNone(m1.tmdb_id)
        self.assertIsNone(m2.movielens_id)
        self.assertIsNone(m2.tmdb_id)
        self.assertEqual(Movie.objects.count(), 2)

    def test_movielens_id_uniqueness(self):
        Movie.objects.create(title='Movie 1', genre='Drama', release_year=2020, movielens_id=101)
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Movie.objects.create(title='Movie 2', genre='Drama', release_year=2021, movielens_id=101)

    def test_tmdb_id_uniqueness(self):
        Movie.objects.create(title='Movie 1', genre='Drama', release_year=2020, tmdb_id=550)
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Movie.objects.create(title='Movie 2', genre='Drama', release_year=2021, tmdb_id=550)


class MovieAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user1 = User.objects.create_user(email='m_user1@example.com', password='StrongPass!2026', name='U1')
        self.user2 = User.objects.create_user(email='m_user2@example.com', password='StrongPass!2026', name='U2')
        self.admin = User.objects.create_superuser(email='m_admin@example.com', password='StrongPass!2026')

    def _auth_as(self, email, password='StrongPass!2026'):
        resp = self.client.post('/auth/login', {'email': email, 'password': password}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_movie_list_empty_database(self):
        resp = self.client.get('/movies')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, [])

    def test_movie_list_fields_deterministic_ordering_and_no_n_plus_one(self):
        m1 = Movie.objects.create(title='Alpha', genre='Action', release_year=2020)
        m2 = Movie.objects.create(title='Beta', genre='Sci-Fi', release_year=2022, poster_url='/beta.jpg', overview='Desc')
        m3 = Movie.objects.create(title='Alpha', genre='Drama', release_year=2020)
        Rating.objects.create(user=self.user1, movie=m2, score=5)
        Rating.objects.create(user=self.user2, movie=m2, score=4)

        with self.assertNumQueries(1):
            resp = self.client.get('/movies')

        self.assertEqual(resp.status_code, 200)
        self.assertIsInstance(resp.data, list)
        self.assertEqual([item['movieId'] for item in resp.data], [m2.movie_id, m1.movie_id, m3.movie_id])
        expected_keys = {
            'movieId', 'title', 'genre', 'releaseYear', 'posterUrl',
            'overview', 'movielensId', 'tmdbId', 'trailerKey', 'averageRating', 'ratingCount',
        }
        self.assertEqual(set(resp.data[0].keys()), expected_keys)
        self.assertEqual(resp.data[0]['averageRating'], 4.5)
        self.assertEqual(resp.data[0]['ratingCount'], 2)

    def test_movie_detail_existing_nonexistent_and_nullable_fields(self):
        m = Movie.objects.create(title='Minimal', genre=None, release_year=2019, poster_url=None, overview=None)
        resp = self.client.get(f'/movies/{m.movie_id}')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['movieId'], m.movie_id)
        self.assertIsNone(resp.data['genre'])
        self.assertIsNone(resp.data['posterUrl'])
        self.assertIsNone(resp.data['overview'])
        self.assertEqual(resp.data['averageRating'], 0.0)
        self.assertEqual(resp.data['ratingCount'], 0)

        missing = self.client.get('/movies/999999')
        self.assertEqual(missing.status_code, 404)

    def test_movie_search_and_filters(self):
        Movie.objects.create(title='Toy Story', genre="Animation|Children's|Comedy", release_year=1995)
        Movie.objects.create(title='Toy Story 2', genre="Animation|Comedy", release_year=1999)
        Movie.objects.create(title='Interstellar', genre='Sci-Fi|Drama', release_year=2014)
        Movie.objects.create(title='Blade Runner', genre='Sci-Fi', release_year=1982)

        # D1: Spring-compatible /movies/search requires genre and uses exact equality
        self.assertEqual(self.client.get('/movies/search').status_code, 400)
        self.assertEqual(self.client.get('/movies/search?genre=%20%20').status_code, 400)

        exact = self.client.get('/movies/search?genre=Sci-Fi')
        self.assertEqual(exact.status_code, 200)
        self.assertEqual([m['title'] for m in exact.data], ['Blade Runner'])

        # Partial case-insensitive title & genre filtering on /movies (React-compatible)
        r1 = self.client.get('/movies?q=toy')
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(len(r1.data), 2)

        r2 = self.client.get('/movies?genre=sci-fi')
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(r2.data), 2)

        # Combined genre + releaseYear filter
        r3 = self.client.get('/movies?genre=comedy&releaseYear=1999')
        self.assertEqual(r3.status_code, 200)
        self.assertEqual(len(r3.data), 1)
        self.assertEqual(r3.data[0]['title'], 'Toy Story 2')

        # Whitespace-only query acts as no filter on /movies
        r4 = self.client.get('/movies?q=%20%20%20')
        self.assertEqual(r4.status_code, 200)
        self.assertEqual(len(r4.data), 4)

        # No results
        r5 = self.client.get('/movies?q=NonexistentMovieXYZ')
        self.assertEqual(r5.status_code, 200)
        self.assertEqual(r5.data, [])

        # Invalid releaseYear & sort
        self.assertEqual(self.client.get('/movies?releaseYear=notanint').status_code, 400)
        self.assertEqual(self.client.get('/movies?sort=INVALID').status_code, 400)

    def test_leading_articles_match_movielens_titles(self):
        for title, year in (
            ('Matrix, The (1999)', 1999), ('Bug\'s Life, A (1998)', 1998), ('Ideal Husband, An (1999)', 1999),
            ('Matrix Reloaded (2003)', 2003), ('There\'s Something About Mary (1998)', 1998),
            ('City of Lost Children, The (Cité des enfants perdus, La) (1995)', 1995), ('The Thing (1982)', 1982),
        ):
            Movie.objects.create(title=title, genre='Drama', release_year=year)

        def found(query):
            return sorted(m['title'].split(' (')[0] for m in self.client.get('/movies', {'q': query}).data)

        for query in ('The Matrix', 'the  matrix', 'The Mat', 'The Matrix (1999)', 'Matrix, The'):
            self.assertEqual(found(query), ['Matrix, The'], query)
        self.assertEqual(found('A Bug\'s Life'), ['Bug\'s Life, A'])
        self.assertEqual(found('an ideal husband'), ['Ideal Husband, An'])
        self.assertEqual(found('The City of Lost Children'), ['City of Lost Children, The'])
        self.assertEqual(found('The Thing'), ['The Thing'])
        self.assertEqual(found('matrix'), ['Matrix Reloaded', 'Matrix, The'])
        self.assertEqual(found('The Matrix (2003)'), [])
        self.assertEqual(found('A Matrix'), [])
        self.assertEqual(found('The (.*'), [])
        self.assertTrue(Movie.objects.filter(title='Matrix, The (1999)').exists())

    def test_keyword_and_minimum_filters_cover_every_page(self):
        for i in range(30):
            Movie.objects.create(title=f'Film {i:02d}', genre='Comedy', release_year=1970 + i)
        last = Movie.objects.create(title='Zulu, The (1964)', genre='War|Drama', release_year=1964)
        Rating.objects.create(user=self.user1, movie=last, score=4)

        def titles(**params):
            return [m['title'] for m in self.client.get('/movies', {'page': 1, 'pageSize': 5, **params}).data['results']]

        self.assertEqual(titles(keyword='war'), ['Zulu, The (1964)'])
        self.assertEqual(titles(keyword='the zulu'), ['Zulu, The (1964)'])
        self.assertEqual(titles(minRating='3.5'), ['Zulu, The (1964)'])
        self.assertEqual(titles(minYear='1998', sort='YEAR_ASC'), ['Film 28', 'Film 29'])
        self.assertEqual(self.client.get('/movies?page=1&pageSize=5&keyword=comedy').data['count'], 30)
        # `q` still matches titles only
        self.assertEqual(titles(q='war'), [])
        for bad in ('minYear=x', 'minYear=1.5', 'minRating=nan', 'minRating=abc', 'minYear=99999999999', 'keyword=%00'):
            self.assertEqual(self.client.get(f'/movies?{bad}').status_code, 400, bad)

    def test_null_characters_in_search_return_400(self):
        for url in (
            '/movies?q=mat%00rix', '/movies?title=%00', '/movies?search=a%00', '/api/movies/?genre=Sci%00Fi',
            '/movies/search?genre=Sci%00Fi',
        ):
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 400, url)
            self.assertIn('Null characters', str(resp.data))

    def test_trending_and_average_rating_aggregates(self):
        m_unrated = Movie.objects.create(title='Unrated', genre='Drama', release_year=2020)
        m_low = Movie.objects.create(title='Low', genre='Drama', release_year=2021)
        m_high = Movie.objects.create(title='High', genre='Drama', release_year=2022)
        user3 = User.objects.create_user(email='m_user3@example.com', password='StrongPass!2026', name='U3')

        Rating.objects.create(user=self.user1, movie=m_low, score=1)
        Rating.objects.create(user=self.user2, movie=m_low, score=2)
        Rating.objects.create(user=user3, movie=m_low, score=2)
        r_high = Rating.objects.create(user=self.user1, movie=m_high, score=5)

        trend = self.client.get('/movies/trending')
        self.assertEqual(trend.status_code, 200)
        self.assertEqual([m['movieId'] for m in trend.data], [m_high.movie_id, m_low.movie_id])

        # D3: Full double precision preserved for non-terminating averages (1+2+2)/3 = 1.6666666666666667
        low_avg = self.client.get(f'/movies/{m_low.movie_id}/average-rating').data
        self.assertAlmostEqual(low_avg, 5 / 3, places=10)
        self.assertNotEqual(low_avg, 1.67)
        low_detail = self.client.get(f'/movies/{m_low.movie_id}').data
        self.assertAlmostEqual(low_detail['averageRating'], 5 / 3, places=10)

        # Average rating endpoint
        self.assertEqual(self.client.get(f'/movies/{m_unrated.movie_id}/average-rating').data, 0.0)
        self.assertEqual(self.client.get(f'/movies/{m_high.movie_id}/average-rating').data, 5.0)
        self.assertEqual(self.client.get('/movies/999999/average-rating').status_code, 404)

        # Update rating & verify aggregate reflects change
        r_high.score = 3
        r_high.save()
        self.assertEqual(self.client.get(f'/movies/{m_high.movie_id}/average-rating').data, 3.0)

    def test_optional_pagination_and_bounds(self):
        for i in range(5):
            Movie.objects.create(title=f'Movie {i}', genre='Action', release_year=2020 + i)

        # Bare array when page is omitted
        bare = self.client.get('/movies')
        self.assertIsInstance(bare.data, list)
        self.assertEqual(len(bare.data), 5)

        # Paginated when page is provided
        p1 = self.client.get('/movies?page=1&pageSize=2')
        self.assertEqual(p1.status_code, 200)
        self.assertEqual(set(p1.data.keys()), {'count', 'next', 'previous', 'results'})
        self.assertEqual(p1.data['count'], 5)
        self.assertEqual(len(p1.data['results']), 2)

        # Invalid page & invalid pageSize
        self.assertEqual(self.client.get('/movies?page=99').status_code, 404)
        self.assertEqual(self.client.get('/movies?page=1&pageSize=0').status_code, 400)
        self.assertEqual(self.client.get('/movies?page=1&pageSize=abc').status_code, 400)

        # pageSize capped at 100
        capped = self.client.get('/movies?page=1&pageSize=500')
        self.assertEqual(capped.status_code, 200)

    def test_admin_movie_management_permissions_and_validation(self):
        payload = {'title': 'Dune', 'genre': 'Sci-Fi', 'releaseYear': 2021, 'tmdbId': 438631}

        # Unauthenticated rejected (401)
        self.assertEqual(self.client.post('/admin/movies', payload, format='json').status_code, 401)
        self.assertEqual(self.client.post('/movies', payload, format='json').status_code, 401)

        # Ordinary USER rejected (403)
        self._auth_as('m_user1@example.com')
        self.assertEqual(self.client.post('/admin/movies', payload, format='json').status_code, 403)
        self.assertEqual(self.client.post('/movies', payload, format='json').status_code, 403)

        # D2: ADMIN allowed (200 on Spring-compatible routes, 201 on /api/ routes)
        self._auth_as('m_admin@example.com')
        created = self.client.post('/admin/movies', payload, format='json')
        self.assertEqual(created.status_code, 200)
        movie_id = created.data['movieId']

        created_api = self.client.post('/api/admin/movies/', {
            'title': 'Dune API',
            'genre': 'Sci-Fi',
            'releaseYear': 2021,
        }, format='json')
        self.assertEqual(created_api.status_code, 201)

        created_spring_movies = self.client.post('/movies', {
            'title': 'Dune Movies Route',
            'genre': 'Sci-Fi',
            'releaseYear': 2021,
        }, format='json')
        self.assertEqual(created_spring_movies.status_code, 200)

        # Duplicate tmdbId rejected safely (400)
        dup = self.client.post('/admin/movies', {
            'title': 'Dune Duplicate',
            'genre': 'Sci-Fi',
            'releaseYear': 2021,
            'tmdbId': 438631,
        }, format='json')
        self.assertEqual(dup.status_code, 400)
        self.assertIn('tmdbId', dup.data)

        # MovieLens ID is optional, stored when given, and must be a unique positive integer
        self.assertIsNone(created.data['movielensId'])
        linked = {'title': 'Heat (1995)', 'genre': 'Crime', 'releaseYear': 1995, 'movielensId': 6}
        self.assertEqual(self.client.post('/admin/movies', linked, format='json').data['movielensId'], 6)
        for bad_id in (6, 0, -1, 'abc', 2147483648):
            rejected = self.client.post('/admin/movies', {**linked, 'movielensId': bad_id}, format='json')
            self.assertEqual(rejected.status_code, 400, bad_id)
            self.assertIn('movielensId', rejected.data)

        # Invalid data rejected (400)
        bad = self.client.post('/admin/movies', {'title': '   ', 'releaseYear': 1500}, format='json')
        self.assertEqual(bad.status_code, 400)

        # USER cannot delete; ADMIN can delete (204)
        self._auth_as('m_user1@example.com')
        self.assertEqual(self.client.delete(f'/admin/movies/{movie_id}').status_code, 403)

        # D4: Attach Rating, Watchlist, and ChatMessage before deleting movie
        movie_obj = Movie.objects.get(movie_id=movie_id)
        Rating.objects.create(user=self.user1, movie=movie_obj, score=5)
        Watchlist.objects.create(user=self.user1, movie=movie_obj)
        chat_msg = ChatMessage.objects.create(
            sender=self.user1,
            sender_name=self.user1.name,
            receiver=self.user2,
            receiver_name=self.user2.name,
            shared_movie=movie_obj,
            shared_movie_title=movie_obj.title,
        )

        self._auth_as('m_admin@example.com')
        self.assertEqual(self.client.delete(f'/admin/movies/{movie_id}').status_code, 204)
        self.assertEqual(self.client.delete(f'/admin/movies/{movie_id}').status_code, 404)
        self.assertEqual(Rating.objects.filter(movie_id=movie_id).count(), 0)
        self.assertEqual(Watchlist.objects.filter(movie_id=movie_id).count(), 0)
        chat_msg.refresh_from_db()
        self.assertIsNone(chat_msg.shared_movie)
        self.assertEqual(chat_msg.shared_movie_title, 'Dune')
