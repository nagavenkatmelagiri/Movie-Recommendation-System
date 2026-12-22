from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.chat.models import ChatMessage
from apps.movies.models import Movie
from apps.ratings.models import Rating
from apps.social.models import Follow
from apps.watchlist.models import Watchlist, WatchlistStatus
from apps.watchlist.serializers import WatchlistUpsertSerializer

User = get_user_model()


class WatchlistModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email='w1@example.com', name='Watcher', password='pw')
        self.movie1 = Movie.objects.create(title='The Matrix', genre='Sci-Fi', release_year=1999)
        self.movie2 = Movie.objects.create(title='The Dark Knight', genre='Action', release_year=2008)

    def test_watchlist_creation_and_default_status(self):
        entry = Watchlist.objects.create(user=self.user, movie=self.movie1)
        self.assertEqual(entry.status, WatchlistStatus.PLAN_TO_WATCH)
        self.assertIsNotNone(entry.added_at)
        self.assertIsNotNone(entry.updated_at)
        self.assertEqual(self.user.watchlists.count(), 1)
        self.assertEqual(self.movie1.watchlisted_by.count(), 1)

    def test_watchlist_status_validation(self):
        for status_val in WatchlistStatus.values:
            entry = Watchlist(user=self.user, movie=self.movie1, status=status_val)
            entry.full_clean()

        invalid_entry = Watchlist(user=self.user, movie=self.movie2, status='INVALID_STATUS')
        with self.assertRaises(ValidationError):
            invalid_entry.full_clean()

    def test_watchlist_status_database_constraint(self):
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Watchlist.objects.create(user=self.user, movie=self.movie2, status='INVALID_STATUS')

    def test_duplicate_watchlist_prevention(self):
        Watchlist.objects.create(user=self.user, movie=self.movie1, status=WatchlistStatus.WATCHING)
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Watchlist.objects.create(user=self.user, movie=self.movie1, status=WatchlistStatus.COMPLETED)

    def test_user_deletion_cascades_watchlist(self):
        Watchlist.objects.create(user=self.user, movie=self.movie1)
        self.user.delete()
        self.assertEqual(Watchlist.objects.count(), 0)

    def test_movie_deletion_cascades_watchlist(self):
        Watchlist.objects.create(user=self.user, movie=self.movie1)
        self.movie1.delete()
        self.assertEqual(Watchlist.objects.count(), 0)


class WatchlistAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user1 = User.objects.create_user(email='wa1@example.com', password='StrongPass!2026', name='WA 1')
        self.user2 = User.objects.create_user(email='wa2@example.com', password='StrongPass!2026', name='WA 2')
        self.movie1 = Movie.objects.create(title='Arrival', genre='Sci-Fi', release_year=2016)
        self.movie2 = Movie.objects.create(title='Dune', genre='Sci-Fi', release_year=2021)

    def _auth_as(self, email):
        resp = self.client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_watchlist_crud_statuses_fallbacks_and_upsert(self):
        # Unauthenticated rejected
        self.assertEqual(self.client.post('/watchlist', {'movieId': self.movie1.movie_id}, format='json').status_code, 401)
        self.assertEqual(self.client.get(f'/watchlist/{self.user1.user_id}').status_code, 401)

        self._auth_as('wa1@example.com')

        # Add with default status and unrated fallback values
        r1 = self.client.post('/watchlist', {
            'userId': self.user2.user_id,  # ignored; owner is request.user
            'movieId': self.movie1.movie_id,
            'userRating': 0,
        }, format='json')
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.data['userId'], self.user1.user_id)
        self.assertEqual(r1.data['status'], 'PLAN_TO_WATCH')
        self.assertEqual(r1.data['notes'], '')
        self.assertEqual(r1.data['userRating'], 0)
        self.assertEqual(r1.data['averageRating'], 0.0)

        # Test all 4 valid statuses via PUT/POST upsert (including trim + uppercase)
        for raw_status, expected in [
            (' watching ', 'WATCHING'),
            ('COMPLETED', 'COMPLETED'),
            ('favorite', 'FAVORITE'),
            ('PLAN_TO_WATCH', 'PLAN_TO_WATCH'),
        ]:
            upd = self.client.put('/watchlist', {
                'movieId': self.movie1.movie_id,
                'status': raw_status,
                'notes': '  Great film  ',
                'userRating': 5,
            }, format='json')
            self.assertEqual(upd.status_code, 200)
            self.assertEqual(upd.data['status'], expected)
            self.assertEqual(upd.data['notes'], 'Great film')
            self.assertEqual(upd.data['userRating'], 5)
        self.assertEqual(Watchlist.objects.filter(user=self.user1, movie=self.movie1).count(), 1)

        # Invalid status & nonexistent movie rejected
        self.assertEqual(self.client.post('/watchlist', {'movieId': self.movie1.movie_id, 'status': 'DROPPED'}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/watchlist', {'movieId': 999999, 'status': 'WATCHING'}, format='json').status_code, 404)

        # Real rating updates WatchlistDto.averageRating
        Rating.objects.create(user=self.user1, movie=self.movie1, score=5)
        lst = self.client.get(f'/watchlist/{self.user1.user_id}')
        self.assertEqual(lst.status_code, 200)
        self.assertEqual(len(lst.data), 1)
        self.assertEqual(lst.data[0]['averageRating'], 5.0)

        # Filter by status
        by_status = self.client.get(f'/watchlist/{self.user1.user_id}/status/plan_to_watch')
        self.assertEqual(by_status.status_code, 200)
        self.assertEqual(len(by_status.data), 1)
        self.assertEqual(self.client.get(f'/watchlist/{self.user1.user_id}/status/INVALID').status_code, 400)

        # Quick-add & delete
        quick = self.client.post(f'/watchlist/{self.user1.user_id}/{self.movie2.movie_id}')
        self.assertEqual(quick.status_code, 200)
        self.assertEqual(quick.data['status'], 'PLAN_TO_WATCH')

        deleted = self.client.delete(f'/watchlist/{self.user1.user_id}/{self.movie2.movie_id}')
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(self.client.delete(f'/watchlist/{self.user1.user_id}/{self.movie2.movie_id}').status_code, 404)

    def test_watchlist_has_the_same_poster_description_and_trailer_as_the_catalog(self):
        movie = Movie.objects.create(
            title='Poster Film', genre='Drama', release_year=2001, tmdb_poster_path='/p.jpg',
            tmdb_overview='From TMDB.', tmdb_trailer_key='abc', tmdb_fetched_at=timezone.now(),
        )
        bare = Movie.objects.create(title='Bare Film', genre='Drama', release_year=2002)
        user = User.objects.create_user(email='poster@example.com', password='password123', name='Poster')
        for film in (movie, bare):
            Watchlist.objects.create(user=user, movie=film)
        self.client.force_authenticate(user)
        entries = {e['movieId']: e for e in self.client.get(f'/watchlist/{user.user_id}').data}
        for film in (movie, bare):
            catalog = self.client.get(f'/movies/{film.movie_id}').data
            for field in ('posterUrl', 'overview', 'trailerKey'):
                self.assertEqual(entries[film.movie_id][field], catalog[field], field)
        self.assertEqual(entries[movie.movie_id]['posterUrl'], 'https://image.tmdb.org/t/p/w500/p.jpg')
        self.assertIsNone(entries[bare.movie_id]['posterUrl'])

    def test_watchlist_cross_user_isolation(self):
        Watchlist.objects.create(user=self.user2, movie=self.movie1, status=WatchlistStatus.FAVORITE)
        self._auth_as('wa1@example.com')

        # User 1 cannot quick-add, delete, or read unrelated User 2's watchlist
        self.assertEqual(self.client.post(f'/watchlist/{self.user2.user_id}/{self.movie2.movie_id}').status_code, 403)
        self.assertEqual(self.client.delete(f'/watchlist/{self.user2.user_id}/{self.movie1.movie_id}').status_code, 403)
        self.assertEqual(self.client.get(f'/watchlist/{self.user2.user_id}').status_code, 403)

        # Follower can read friend's watchlist (FriendsActivity compatibility), still cannot modify/delete
        Follow.objects.create(follower=self.user1, following=self.user2)
        self.assertEqual(self.client.get(f'/watchlist/{self.user2.user_id}').status_code, 200)
        self.assertEqual(self.client.delete(f'/watchlist/{self.user2.user_id}/{self.movie1.movie_id}').status_code, 403)

    def test_shared_watchlist_opens_only_for_the_person_it_was_shared_with(self):
        outsider = User.objects.create_user(email='outsider@example.com', password='StrongPass!2026', name='Out')
        Watchlist.objects.create(user=self.user2, movie=self.movie1, notes='my private note')
        url = f'/watchlist/{self.user2.user_id}'

        def status_for(user):
            self.client.force_authenticate(user)
            return self.client.get(url).status_code

        def share(sender, receiver, list_type):
            self.client.force_authenticate(sender)
            sent = self.client.post(
                '/messages',
                {'receiverId': receiver.user_id, 'message': 'x', 'sharedListType': list_type, 'senderId': self.user2.user_id},
                format='json',
            )
            self.assertEqual(sent.status_code, 200)

        # An ordinary message, another list type, and sharing one's own list back grant nothing
        share(self.user2, self.user1, None)
        share(self.user2, self.user1, 'TOP_PICKS')
        share(self.user1, self.user2, 'WATCHLIST')
        share(self.user1, outsider, 'WATCHLIST')
        self.assertEqual(status_for(self.user1), 403)

        share(self.user2, self.user1, 'WATCHLIST')
        self.assertEqual(status_for(self.user1), 200)
        for path in (url, f'/api{url}/', f'{url}/status/PLAN_TO_WATCH'):
            resp = self.client.get(path)
            self.assertEqual(len(resp.data), 1, path)
            self.assertNotIn('private note', resp.content.decode())
        self.assertFalse(Follow.objects.exists())

        # Reading is all that was shared, and only with that one person
        self.assertEqual(self.client.post(f'{url}/{self.movie1.movie_id}').status_code, 403)
        self.assertEqual(self.client.delete(f'{url}/{self.movie1.movie_id}').status_code, 403)
        self.assertEqual(status_for(outsider), 403)

    def test_owner_can_stop_sharing_with_one_person(self):
        owner, viewer = self.user2, self.user1
        third = User.objects.create_user(email='third@example.com', password='StrongPass!2026', name='Third')
        Watchlist.objects.create(user=owner, movie=self.movie1)

        def share(receiver):
            return ChatMessage.objects.create(sender=owner, receiver=receiver, message='x', shared_list_type='WATCHLIST').id

        def as_user(user):
            self.client.force_authenticate(user)
            return self.client

        def can_read(user):
            return as_user(user).get(f'/watchlist/{owner.user_id}').status_code == 200

        self.assertEqual(APIClient().get('/watchlist/viewers').status_code, 401)
        share(viewer), share(third)
        ChatMessage.objects.create(sender=owner, receiver=owner, message='x', shared_list_type='WATCHLIST')
        last = share(viewer)
        people = [(p['userId'], p['shared'], p['follows']) for p in as_user(owner).get('/watchlist/viewers').data]
        self.assertCountEqual(people, [(viewer.user_id, True, False), (third.user_id, True, False)])

        # Only the owner's own shares can be withdrawn: the URL names just the viewer
        for other in (viewer, third):
            self.assertEqual(as_user(other).get('/watchlist/viewers').data, [])
            self.assertEqual(as_user(other).delete(f'/watchlist/viewers/{viewer.user_id}').status_code, 404)
        self.assertTrue(can_read(viewer))

        gone = as_user(owner).delete(f'/watchlist/viewers/{viewer.user_id}')
        self.assertEqual((gone.status_code, gone.data), (200, {'stillHasAccess': False}))
        self.assertEqual(self.client.delete(f'/watchlist/viewers/{viewer.user_id}').status_code, 404)
        self.assertFalse(can_read(viewer))
        self.assertEqual(self.client.get(f'/watchlist/{owner.user_id}/status/PLAN_TO_WATCH').status_code, 403)
        self.assertTrue(can_read(third))
        # Both people's chats can say that the old link no longer works; nobody else is told
        withdrawal = {'ownerId': owner.user_id, 'viewerId': viewer.user_id, 'messageId': last}
        for user, expected in ((owner, [withdrawal]), (viewer, [withdrawal]), (third, [])):
            self.assertEqual(as_user(user).get('/messages/state').data['withdrawnShares'], expected)

        # Sharing again gives access again, and it can be withdrawn again
        share(viewer)
        self.assertTrue(can_read(viewer))
        Follow.objects.create(follower=viewer, following=owner)
        gone = as_user(owner).delete(f'/watchlist/viewers/{viewer.user_id}')
        self.assertEqual(gone.data, {'stillHasAccess': True})
        self.assertTrue(can_read(viewer))
        me = [p for p in as_user(owner).get('/watchlist/viewers').data if p['userId'] == viewer.user_id]
        self.assertEqual(me, [{'userId': viewer.user_id, 'name': viewer.name, 'picture': None, 'shared': False, 'follows': True}])
        Follow.objects.all().delete()
        self.assertFalse(can_read(viewer))

    def test_notes_are_returned_only_to_their_owner(self):
        secret = 'surprise party film'
        Watchlist.objects.create(
            user=self.user2, movie=self.movie1, status=WatchlistStatus.FAVORITE, notes=secret,
        )
        Follow.objects.create(follower=self.user1, following=self.user2)
        User.objects.create_superuser(email='wa_admin@example.com', password='StrongPass!2026')
        urls = (
            f'/watchlist/{self.user2.user_id}',
            f'/api/watchlist/{self.user2.user_id}/',
            f'/watchlist/{self.user2.user_id}/status/FAVORITE',
        )

        # Followers and admins see title and status, never the note
        for email in ('wa1@example.com', 'wa_admin@example.com'):
            self._auth_as(email)
            for url in urls:
                resp = self.client.get(url)
                self.assertEqual(resp.status_code, 200)
                self.assertEqual(resp.data[0]['title'], 'Arrival')
                self.assertEqual(resp.data[0]['status'], 'FAVORITE')
                self.assertNotIn('notes', resp.data[0])
                self.assertNotIn(secret, resp.content.decode())

        # Admin-only paths: quick-add on someone's behalf and the user detail screen
        quick = self.client.post(f'/watchlist/{self.user2.user_id}/{self.movie1.movie_id}')
        self.assertEqual(quick.status_code, 200)
        self.assertNotIn(secret, quick.content.decode())
        detail = self.client.get(f'/admin/users/{self.user2.user_id}')
        self.assertEqual(detail.data['watchlist'][0]['title'], 'Arrival')
        self.assertNotIn(secret, detail.content.decode())

        # The owner still gets it everywhere
        self._auth_as('wa2@example.com')
        for url in urls:
            self.assertEqual(self.client.get(url).data[0]['notes'], secret)

    def test_notes_never_reach_ratings_or_shared_watchlist_messages(self):
        secret = 'do not tell Sam'
        self._auth_as('wa2@example.com')
        self.client.post('/watchlist', {'movieId': self.movie1.movie_id, 'notes': secret}, format='json')
        self.client.post('/ratings', {'movieId': self.movie1.movie_id, 'score': 4}, format='json')
        self.client.post('/messages', {
            'receiverId': self.user1.user_id, 'message': 'My list', 'sharedListType': 'WATCHLIST',
        }, format='json')

        Follow.objects.create(follower=self.user1, following=self.user2)
        self._auth_as('wa1@example.com')
        for url in (
            f'/ratings/friends/{self.user1.user_id}',
            f'/messages/{self.user1.user_id}/{self.user2.user_id}',
            f'/messages/user/{self.user1.user_id}',
        ):
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(len(resp.data), 1)
            self.assertNotIn(secret, resp.content.decode())

    def test_quick_add_preserves_existing_entry(self):
        Watchlist.objects.create(
            user=self.user1,
            movie=self.movie1,
            status=WatchlistStatus.COMPLETED,
            notes='Loved the ending',
            user_rating=5,
        )
        self._auth_as('wa1@example.com')

        resp = self.client.post(f'/watchlist/{self.user1.user_id}/{self.movie1.movie_id}')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['status'], WatchlistStatus.COMPLETED)
        self.assertEqual(resp.data['notes'], 'Loved the ending')
        self.assertEqual(resp.data['userRating'], 5)
        self.assertEqual(Watchlist.objects.filter(user=self.user1, movie=self.movie1).count(), 1)

    def test_quick_add_narrows_integrity_error_recovery(self):
        self._auth_as('wa1@example.com')
        existing = Watchlist.objects.create(user=self.user1, movie=self.movie1, status=WatchlistStatus.WATCHING)

        class FakeUniqueViolation(Exception):
            pgcode = '23505'
            diag = type('Diag', (), {'constraint_name': 'unique_user_movie_watchlist'})()

        err_unique = IntegrityError('duplicate watchlist')
        err_unique.__cause__ = FakeUniqueViolation()
        with patch('apps.watchlist.views.Watchlist.objects.get_or_create', side_effect=err_unique):
            resp = self.client.post(f'/watchlist/{self.user1.user_id}/{self.movie1.movie_id}')
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp.data['id'], existing.id)

        class FakeUnrelated(Exception):
            pgcode = '23502'
            diag = type('Diag', (), {'constraint_name': 'other_constraint'})()

        err_other = IntegrityError('unrelated error')
        err_other.__cause__ = FakeUnrelated()
        with patch('apps.watchlist.views.Watchlist.objects.get_or_create', side_effect=err_other):
            with self.assertRaises(IntegrityError):
                self.client.post(f'/watchlist/{self.user1.user_id}/{self.movie2.movie_id}')

    def test_watchlist_user_rating_boolean_and_numeric_validation(self):
        self._auth_as('wa1@example.com')

        # Reject JSON booleans, negative, >5, and fractional values
        for bad_rating in (False, True, -1, 6, 3.5):
            resp = self.client.post('/watchlist', {
                'movieId': self.movie1.movie_id,
                'status': 'PLAN_TO_WATCH',
                'userRating': bad_rating,
            }, format='json')
            self.assertEqual(resp.status_code, 400, f"Expected 400 for userRating={bad_rating!r}")

        # Accept 0 as unrated and 1..5 as valid ratings
        r0 = self.client.post('/watchlist', {'movieId': self.movie1.movie_id, 'userRating': 0}, format='json')
        self.assertEqual(r0.status_code, 200)
        self.assertEqual(r0.data['userRating'], 0)

        r4 = self.client.post('/watchlist', {'movieId': self.movie1.movie_id, 'userRating': 4}, format='json')
        self.assertEqual(r4.status_code, 200)
        self.assertEqual(r4.data['userRating'], 4)

    def test_watchlist_upsert_real_postgres_unique_violation_recovery(self):
        # Sequential interleaving triggering a real PostgreSQL 23505 unique_user_movie_watchlist violation
        serializer = WatchlistUpsertSerializer(data={
            'movieId': self.movie1.movie_id,
            'status': 'COMPLETED',
            'notes': 'Done',
            'userRating': 5,
        })
        self.assertTrue(serializer.is_valid())

        Watchlist.objects.create(user=self.user1, movie=self.movie1, status=WatchlistStatus.PLAN_TO_WATCH)

        orig_sfu = Watchlist.objects.select_for_update
        first_calls = [0]

        def interleaved_sfu(*args, **kwargs):
            qs = orig_sfu(*args, **kwargs)
            orig_filter = qs.filter

            def fake_filter(*f_args, **f_kwargs):
                filtered = orig_filter(*f_args, **f_kwargs)
                if first_calls[0] == 0:
                    first_calls[0] += 1
                    return filtered.none()
                return filtered

            qs.filter = fake_filter
            return qs

        with patch.object(Watchlist.objects, 'select_for_update', side_effect=interleaved_sfu):
            saved = serializer.save_for_user(self.user1)

        self.assertEqual(saved.status, WatchlistStatus.COMPLETED)
        self.assertEqual(saved.notes, 'Done')
        self.assertEqual(saved.user_rating, 5)
        self.assertEqual(Watchlist.objects.filter(user=self.user1, movie=self.movie1).count(), 1)
