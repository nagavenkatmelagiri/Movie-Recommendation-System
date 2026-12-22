from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIClient

from apps.movies.models import Movie
from apps.ratings.models import Rating
from apps.ratings.serializers import RatingUpsertSerializer
from apps.social.models import Follow

User = get_user_model()


class RatingModelTests(TestCase):
    def setUp(self):
        self.user1 = User.objects.create_user(email='r1@example.com', name='Rater 1', password='pw')
        self.user2 = User.objects.create_user(email='r2@example.com', name='Rater 2', password='pw')
        self.movie = Movie.objects.create(title='Interstellar', genre='Sci-Fi', release_year=2014)

    def test_rating_creation_and_relationships(self):
        rating = Rating.objects.create(user=self.user1, movie=self.movie, score=5, review_text='Masterpiece')
        self.assertIsNotNone(rating.rating_id)
        self.assertEqual(rating.user, self.user1)
        self.assertEqual(rating.movie, self.movie)
        self.assertEqual(self.user1.ratings.count(), 1)
        self.assertEqual(self.movie.ratings.count(), 1)

    def test_rating_score_validation(self):
        for invalid_score in (0, -1, 6):
            invalid_rating = Rating(user=self.user1, movie=self.movie, score=invalid_score)
            with self.assertRaises(ValidationError):
                invalid_rating.full_clean()
            with transaction.atomic():
                with self.assertRaises(IntegrityError):
                    Rating.objects.create(user=self.user1, movie=self.movie, score=invalid_score)

        valid_rating = Rating(user=self.user1, movie=self.movie, score=4)
        valid_rating.full_clean()
        valid_rating.save()
        self.assertEqual(valid_rating.score, 4)

    def test_duplicate_rating_prevention(self):
        Rating.objects.create(user=self.user1, movie=self.movie, score=5)
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Rating.objects.create(user=self.user1, movie=self.movie, score=3)

        Rating.objects.create(user=self.user2, movie=self.movie, score=4)
        self.assertEqual(self.movie.ratings.count(), 2)

    def test_movie_deletion_cascades_ratings(self):
        Rating.objects.create(user=self.user1, movie=self.movie, score=5)
        self.movie.delete()
        self.assertEqual(Rating.objects.count(), 0)

    def test_user_deletion_cascades_ratings(self):
        Rating.objects.create(user=self.user1, movie=self.movie, score=4)
        Rating.objects.create(user=self.user2, movie=self.movie, score=5)
        self.user1.delete()
        self.assertEqual(Rating.objects.count(), 1)
        self.assertEqual(Rating.objects.first().user, self.user2)


class RatingAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user1 = User.objects.create_user(email='ra1@example.com', password='StrongPass!2026', name='RA 1')
        self.user2 = User.objects.create_user(email='ra2@example.com', password='StrongPass!2026', name='RA 2')
        self.movie1 = Movie.objects.create(title='Inception', genre='Sci-Fi', release_year=2010)
        self.movie2 = Movie.objects.create(title='Memento', genre='Thriller', release_year=2000)

    def _auth_as(self, email):
        resp = self.client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_rating_create_upsert_ownership_and_movie_aggregate(self):
        # Unauthenticated rejected
        unauth = self.client.post('/ratings', {'movie': {'movieId': self.movie1.movie_id}, 'score': 5}, format='json')
        self.assertEqual(unauth.status_code, 401)

        # User 1 creates rating (even if spoofed userId is sent, owner is request.user)
        self._auth_as('ra1@example.com')
        r1 = self.client.post('/ratings', {
            'user': {'userId': self.user2.user_id},
            'movie': {'movieId': self.movie1.movie_id},
            'score': 4,
            'reviewText': 'Great',
        }, format='json')
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.data['user']['userId'], self.user1.user_id)
        self.assertNotIn('password', r1.data['user'])
        self.assertEqual(Rating.objects.filter(user=self.user2).count(), 0)

        # Upsert updates existing rating without creating duplicate
        r2 = self.client.post('/ratings', {
            'movie': {'movieId': self.movie1.movie_id},
            'score': 5,
            'reviewText': 'Masterpiece',
        }, format='json')
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(Rating.objects.filter(user=self.user1, movie=self.movie1).count(), 1)
        self.assertEqual(r2.data['score'], 5)
        self.assertEqual(self.client.get(f'/movies/{self.movie1.movie_id}/average-rating').data, 5.0)

    def test_rating_validation_and_nonexistent_movie(self):
        self._auth_as('ra1@example.com')
        self.assertEqual(self.client.post('/ratings', {'movie': {'movieId': 999999}, 'score': 5}, format='json').status_code, 404)
        for bad_score in (0, -1, 6, 'five', True):
            resp = self.client.post('/ratings', {'movie': {'movieId': self.movie1.movie_id}, 'score': bad_score}, format='json')
            self.assertEqual(resp.status_code, 400)

    def test_rating_history_friends_and_user_movie_lookup(self):
        Rating.objects.create(user=self.user1, movie=self.movie1, score=5, review_text='Loved it')
        Rating.objects.create(user=self.user2, movie=self.movie2, score=4, review_text='Nice')
        Follow.objects.create(follower=self.user1, following=self.user2)

        self._auth_as('ra1@example.com')

        # History returns List<Movie>
        hist = self.client.get(f'/ratings/history/{self.user1.user_id}')
        self.assertEqual(hist.status_code, 200)
        self.assertEqual([m['movieId'] for m in hist.data], [self.movie1.movie_id])

        # Cross-user history denied (403); missing user 404
        self.assertEqual(self.client.get(f'/ratings/history/{self.user2.user_id}').status_code, 403)

        # Friends' ratings
        friends = self.client.get(f'/ratings/friends/{self.user1.user_id}')
        self.assertEqual(friends.status_code, 200)
        self.assertEqual(len(friends.data), 1)
        self.assertEqual(friends.data[0]['user'], {'userId': self.user2.user_id, 'name': self.user2.name, 'picture': None})
        self.assertNotIn('ra2@example.com', friends.content.decode())
        self.assertEqual(self.client.get(f'/ratings/friends/{self.user2.user_id}').status_code, 403)

        # User/movie lookup: rated -> JSON; unrated -> empty 200 body; cross-user -> 403
        found = self.client.get(f'/ratings/user/{self.user1.user_id}/movie/{self.movie1.movie_id}')
        self.assertEqual(found.status_code, 200)
        self.assertEqual(found.data['score'], 5)

        empty = self.client.get(f'/ratings/user/{self.user1.user_id}/movie/{self.movie2.movie_id}')
        self.assertEqual(empty.status_code, 200)
        self.assertEqual(empty.content, b'')

        self.assertEqual(self.client.get(f'/ratings/user/{self.user2.user_id}/movie/{self.movie2.movie_id}').status_code, 403)
        self.assertEqual(self.client.get(f'/ratings/user/{self.user1.user_id}/movie/999999').status_code, 404)

    def test_nested_movie_id_strict_validation(self):
        self._auth_as('ra1@example.com')

        # Valid positive integer and numeric string
        ok_int = self.client.post('/ratings', {'movie': {'movieId': self.movie1.movie_id}, 'score': 4}, format='json')
        self.assertEqual(ok_int.status_code, 200)
        ok_str = self.client.post('/ratings', {'movie': {'movieId': str(self.movie1.movie_id)}, 'score': 5}, format='json')
        self.assertEqual(ok_str.status_code, 200)

        # Reject fractional, boolean, zero, negative, non-numeric string, and missing movieId
        for bad_movie in (
            {'movieId': 1.9},
            {'movieId': '1.9'},
            {'movieId': True},
            {'movieId': False},
            {'movieId': 0},
            {'movieId': -1},
            {'movieId': 'abc'},
            {},
        ):
            resp = self.client.post('/ratings', {'movie': bad_movie, 'score': 5}, format='json')
            self.assertEqual(resp.status_code, 400, f"Expected 400 for movie={bad_movie}")

    def test_rating_upsert_real_postgres_unique_violation_recovery(self):
        # Sequential interleaving triggering a real PostgreSQL 23505 unique_user_movie_rating violation
        serializer = RatingUpsertSerializer(data={'movie': {'movieId': self.movie1.movie_id}, 'score': 5, 'reviewText': 'Updated'})
        self.assertTrue(serializer.is_valid())

        # Insert conflicting row after validation
        Rating.objects.create(user=self.user1, movie=self.movie1, score=2, review_text='Initial')

        orig_sfu = Rating.objects.select_for_update
        first_calls = [0]

        def interleaved_sfu(*args, **kwargs):
            qs = orig_sfu(*args, **kwargs)
            orig_filter = qs.filter

            def fake_filter(*f_args, **f_kwargs):
                filtered = orig_filter(*f_args, **f_kwargs)
                if first_calls[0] == 0:
                    first_calls[0] += 1
                    # Simulate pre-INSERT check returning None before concurrent commit
                    return filtered.none()
                return filtered

            qs.filter = fake_filter
            return qs

        with patch.object(Rating.objects, 'select_for_update', side_effect=interleaved_sfu):
            saved = serializer.save_for_user(self.user1)

        self.assertEqual(saved.score, 5)
        self.assertEqual(saved.review_text, 'Updated')
        self.assertEqual(Rating.objects.filter(user=self.user1, movie=self.movie1).count(), 1)

    def test_rating_unrelated_integrity_error_is_reraised(self):
        class FakePgNotNull(Exception):
            pgcode = '23502'
            diag = type('Diag', (), {'constraint_name': 'not_null_violation'})()

        err = IntegrityError('null value violation')
        err.__cause__ = FakePgNotNull()

        serializer = RatingUpsertSerializer(data={'movie': {'movieId': self.movie1.movie_id}, 'score': 5})
        self.assertTrue(serializer.is_valid())
        with patch('apps.ratings.serializers.Rating.objects.create', side_effect=err):
            with self.assertRaises(IntegrityError):
                serializer.save_for_user(self.user1)
