from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.movies.models import Movie
from apps.ratings.models import Rating
from apps.social.models import Follow
from apps.watchlist.models import Watchlist

User = get_user_model()
URL = '/auth/me/activity'


class MyActivityTests(TestCase):
    def setUp(self):
        self.me, self.other = (
            User.objects.create_user(email=f'{name}@example.com', password='StrongPass!2026', name=name)
            for name in ('me', 'other')
        )
        self.client = APIClient()
        self.client.force_authenticate(self.me)

    def movie(self, number, genre='Drama', **fields):
        return Movie.objects.create(title=f'Film {number}', genre=genre, release_year=2000, **fields)

    def rate(self, scores_and_genres, user=None):
        return [
            Rating.objects.create(user=user or self.me, movie=self.movie(i, genre), score=score)
            for i, (score, genre) in enumerate(scores_and_genres)
        ]

    def test_needs_a_session(self):
        for url in (URL, '/api/auth/me/activity/'):
            self.assertEqual(APIClient().get(url).status_code, 401)
            self.assertEqual(self.client.get(url).status_code, 200)

    def test_a_new_account_has_nothing(self):
        self.assertEqual(self.client.get(URL).data, {
            'filmsRated': 0, 'reviews': 0, 'watchlist': 0, 'followers': 0, 'following': 0,
            'taste': None, 'tasteNeeds': 5, 'recentlyRated': [], 'favorites': [],
        })

    def test_counts_only_what_is_mine(self):
        film = self.movie('A', tmdb_poster_path='/a.jpg', tmdb_fetched_at=timezone.now())
        Rating.objects.create(user=self.me, movie=film, score=2, review_text='Not for me.')
        Rating.objects.create(user=self.me, movie=self.movie('B'), score=5, review_text='')
        Rating.objects.create(user=self.other, movie=film, score=4, review_text='Lovely.')
        Watchlist.objects.create(user=self.me, movie=film, status='FAVORITE', notes='secret')
        Watchlist.objects.create(user=self.me, movie=self.movie('C'), status='WATCHING')
        Watchlist.objects.create(user=self.other, movie=self.movie('D'), status='FAVORITE')
        Follow.objects.create(follower=self.other, following=self.me)
        data = self.client.get(f'{URL}?userId={self.other.pk}').data
        self.assertEqual([data[key] for key in ('filmsRated', 'reviews', 'watchlist', 'followers', 'following')], [2, 1, 2, 1, 0])
        self.assertEqual([(m['title'], m['myScore']) for m in data['recentlyRated']], [('Film B', 5), ('Film A', 2)])
        self.assertEqual([m['title'] for m in data['favorites']], ['Film A'])
        self.assertEqual(data['favorites'][0]['posterUrl'], 'https://image.tmdb.org/t/p/w500/a.jpg')
        self.assertEqual(data['favorites'][0]['averageRating'], 3.0)
        self.assertNotIn('secret', str(data))

    def test_taste_counts_the_genres_of_liked_films(self):
        self.rate([(5, 'Drama|Crime'), (4, 'Crime'), (4, 'Sci-Fi, Drama, Crime'), (1, 'Horror')])
        self.assertIsNone(self.client.get(URL).data['taste'])
        Rating.objects.create(user=self.me, movie=self.movie('X', '(no genres listed)'), score=5)
        self.assertEqual(self.client.get(URL).data['taste'], {
            'averageRating': 3.8,
            'likedCount': 4,
            'topGenres': [{'name': 'Crime', 'count': 3}, {'name': 'Drama', 'count': 2}, {'name': 'Sci-Fi', 'count': 1}],
        })

    def test_taste_without_a_liked_film_has_no_genres(self):
        self.rate([(2, 'Drama')] * 5)
        self.assertEqual(self.client.get(URL).data['taste'], {'averageRating': 2.0, 'likedCount': 0, 'topGenres': []})

    def test_many_films_need_no_more_queries(self):
        self.rate([(5, 'Drama')] * 6)
        with self.assertNumQueries(8):
            self.client.get(URL)
        self.rate([(4, 'Crime')] * 10)
        with self.assertNumQueries(8):
            data = self.client.get(URL).data
        self.assertEqual((data['filmsRated'], len(data['recentlyRated'])), (16, 6))
