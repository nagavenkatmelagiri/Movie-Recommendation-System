import threading
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connections
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from apps.accounts.models import UserRole
from apps.chat.models import ChatMessage
from apps.movies.models import Movie
from apps.ratings.models import Rating
from apps.social.models import Follow
from apps.watchlist.models import Watchlist

User = get_user_model()


class AdminAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.admin = User.objects.create_superuser(email='adm1@example.com', password='StrongPass!2026', name='Admin 1')
        self.user1 = User.objects.create_user(email='admu1@example.com', password='StrongPass!2026', name='User 1')
        self.user2 = User.objects.create_user(email='admu2@example.com', password='StrongPass!2026', name='User 2')
        self.movie1 = Movie.objects.create(title='Dune', genre='Sci-Fi|Action', release_year=2021)

    def _auth_as(self, email):
        resp = self.client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_admin_endpoints_reject_unauthenticated_and_ordinary_users(self):
        endpoints = [
            ('get', '/admin/stats'),
            ('get', '/admin/users'),
            ('get', f'/admin/users/{self.user1.user_id}'),
            ('put', f'/admin/users/{self.user1.user_id}/role'),
            ('delete', f'/admin/users/{self.user1.user_id}'),
        ]
        # Unauthenticated -> 401
        for method, url in endpoints:
            resp = getattr(self.client, method)(url, {'role': 'ADMIN'}, format='json')
            self.assertEqual(resp.status_code, 401, f"Expected 401 for {method} {url}")

        # Ordinary USER -> 403
        self._auth_as('admu1@example.com')
        for method, url in endpoints:
            resp = getattr(self.client, method)(url, {'role': 'ADMIN'}, format='json')
            self.assertEqual(resp.status_code, 403, f"Expected 403 for {method} {url}")

    def test_admin_stats_users_list_and_user_detail(self):
        Rating.objects.create(user=self.user1, movie=self.movie1, score=5, review_text='Great')
        Watchlist.objects.create(user=self.user1, movie=self.movie1)
        Follow.objects.create(follower=self.user1, following=self.user2)
        ChatMessage.objects.create(
            sender=self.user1,
            sender_name='User 1',
            receiver=self.user2,
            receiver_name='User 2',
            message='Hi Bob',
        )

        self._auth_as('adm1@example.com')

        stats = self.client.get('/admin/stats')
        self.assertEqual(stats.status_code, 200)
        self.assertEqual(stats.data['totalUsers'], 3)
        self.assertEqual(stats.data['totalMovies'], 1)
        self.assertEqual(stats.data['totalRatings'], 1)
        self.assertEqual(stats.data['totalWatchlistEntries'], 1)
        self.assertEqual(stats.data['totalMessages'], 1)
        self.assertEqual(stats.data['systemAverageRating'], 5.0)
        self.assertEqual(stats.data['genreDistribution'], {'Sci-Fi': 1, 'Action': 1})

        users = self.client.get('/admin/users')
        self.assertEqual(users.status_code, 200)
        self.assertEqual(len(users.data), 3)
        self.assertNotIn('password', str(users.data))
        u1_row = next(u for u in users.data if u['userId'] == self.user1.user_id)
        self.assertEqual(u1_row['ratingsCount'], 1)
        self.assertEqual(u1_row['watchlistCount'], 1)
        self.assertEqual(u1_row['followingCount'], 1)

        detail = self.client.get(f'/admin/users/{self.user1.user_id}')
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['totalRatings'], 1)
        self.assertEqual(detail.data['averageRating'], 5.0)
        self.assertEqual(len(detail.data['followedFriends']), 1)
        self.assertEqual(len(detail.data['recentMessages']), 1)
        self.assertNotIn('password', str(detail.data))
        self.assertEqual(self.client.get('/admin/users/999999').status_code, 404)

    def test_admin_role_updates_and_last_admin_safeguards(self):
        self._auth_as('adm1@example.com')

        # Last active ADMIN cannot be demoted or deleted
        demote_last = self.client.put(f'/admin/users/{self.admin.user_id}/role', {'role': 'USER'}, format='json')
        self.assertEqual(demote_last.status_code, 400)
        delete_last = self.client.delete(f'/admin/users/{self.admin.user_id}')
        self.assertEqual(delete_last.status_code, 400)

        # Invalid role rejected
        bad_role = self.client.put(f'/admin/users/{self.user1.user_id}/role', {'role': 'SUPERUSER'}, format='json')
        self.assertEqual(bad_role.status_code, 400)

        # Promote user1 -> ADMIN, then demote user1 -> USER
        promote = self.client.put(f'/admin/users/{self.user1.user_id}/role', {'role': 'ADMIN'}, format='json')
        self.assertEqual(promote.status_code, 200)
        self.assertEqual(promote.data['role'], UserRole.ADMIN)
        self.user1.refresh_from_db()
        self.assertEqual(self.user1.role, UserRole.ADMIN)

        demote = self.client.put(f'/admin/users/{self.user1.user_id}/role', {'role': 'USER'}, format='json')
        self.assertEqual(demote.status_code, 200)
        self.assertEqual(demote.data['role'], UserRole.USER)

    def test_admin_user_deletion_cascades_and_preserves_chat_history(self):
        Rating.objects.create(user=self.user1, movie=self.movie1, score=4)
        Watchlist.objects.create(user=self.user1, movie=self.movie1)
        Follow.objects.create(follower=self.user1, following=self.user2)
        msg = ChatMessage.objects.create(
            sender=self.user1,
            sender_name='User 1',
            receiver=self.user2,
            receiver_name='User 2',
            message='Preserved after delete',
        )

        self._auth_as('adm1@example.com')
        resp = self.client.delete(f'/admin/users/{self.user1.user_id}')
        self.assertEqual(resp.status_code, 204)
        self.assertFalse(User.objects.filter(user_id=self.user1.user_id).exists())
        self.assertEqual(Rating.objects.filter(user_id=self.user1.user_id).count(), 0)
        self.assertEqual(Watchlist.objects.filter(user_id=self.user1.user_id).count(), 0)
        self.assertEqual(Follow.objects.count(), 0)

        msg.refresh_from_db()
        self.assertIsNone(msg.sender)
        self.assertEqual(msg.sender_name, 'User 1')


class AdminConcurrencyTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.admin1 = User.objects.create_superuser(email='con_adm1@example.com', password='StrongPass!2026', name='CA 1')
        self.admin2 = User.objects.create_superuser(email='con_adm2@example.com', password='StrongPass!2026', name='CA 2')

    def _get_token(self, email):
        client = APIClient()
        resp = client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        return resp.data['token']

    def test_concurrent_last_admin_demotion_prevents_zero_admins(self):
        token1 = self._get_token('con_adm1@example.com')
        token2 = self._get_token('con_adm2@example.com')
        barrier = threading.Barrier(2)
        results = []

        def worker(token, target_id):
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
                barrier.wait(timeout=10)
                resp = client.put(f'/admin/users/{target_id}/role', {'role': 'USER'}, format='json')
                results.append(resp.status_code)
            finally:
                connections.close_all()

        t1 = threading.Thread(target=worker, args=(token1, self.admin2.user_id))
        t2 = threading.Thread(target=worker, args=(token2, self.admin1.user_id))
        t1.start()
        t2.start()
        t1.join(timeout=15)
        t2.join(timeout=15)

        self.assertEqual(len(results), 2)
        self.assertEqual(results.count(200), 1, f"Expected exactly 1 success, got {results}")
        self.assertTrue(any(code in (400, 403) for code in results), f"Expected rejection, got {results}")
        self.assertGreaterEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 1)

    def test_concurrent_last_admin_deletion_prevents_zero_admins(self):
        token1 = self._get_token('con_adm1@example.com')
        token2 = self._get_token('con_adm2@example.com')
        barrier = threading.Barrier(2)
        results = []

        def worker(token, target_id):
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
                barrier.wait(timeout=10)
                resp = client.delete(f'/admin/users/{target_id}')
                results.append(resp.status_code)
            finally:
                connections.close_all()

        t1 = threading.Thread(target=worker, args=(token1, self.admin2.user_id))
        t2 = threading.Thread(target=worker, args=(token2, self.admin1.user_id))
        t1.start()
        t2.start()
        t1.join(timeout=15)
        t2.join(timeout=15)

        self.assertEqual(len(results), 2)
        self.assertEqual(results.count(204), 1, f"Expected exactly 1 deletion, got {results}")
        self.assertTrue(any(code in (400, 401, 403) for code in results), f"Expected rejection, got {results}")
        self.assertGreaterEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 1)

    def test_stale_actor_demoted_mid_flight_is_rejected_with_403(self):
        from apps.admin_api import views as admin_views

        user_c = User.objects.create_user(email='con_userc@example.com', password='StrongPass!2026', name='User C')
        token_a = self._get_token('con_adm1@example.com')
        token_b = self._get_token('con_adm2@example.com')

        b_entered_lock = threading.Event()
        b_proceed = threading.Event()
        b_results = []
        orig_lock_helper = admin_views._lock_admins_and_target_user

        def coordinated_lock_helper(actor_id, target_uid):
            # Pause only Admin B's request targeting User C after initial DRF auth/permission passed
            if int(actor_id) == self.admin2.user_id and int(target_uid) == user_c.user_id:
                b_entered_lock.set()
                b_proceed.wait(timeout=10)
            return orig_lock_helper(actor_id, target_uid)

        def worker_b():
            try:
                client_b = APIClient()
                client_b.credentials(HTTP_AUTHORIZATION=f'Bearer {token_b}')
                resp = client_b.put(f'/admin/users/{user_c.user_id}/role', {'role': 'ADMIN'}, format='json')
                b_results.append(resp.status_code)
            finally:
                connections.close_all()

        with patch.object(admin_views, '_lock_admins_and_target_user', side_effect=coordinated_lock_helper):
            t_b = threading.Thread(target=worker_b)
            t_b.start()

            self.assertTrue(b_entered_lock.wait(timeout=10), 'Admin B request did not reach lock helper in time')

            # Admin A demotes Admin B via a separate API request/connection before B acquires locks
            client_a = APIClient()
            client_a.credentials(HTTP_AUTHORIZATION=f'Bearer {token_a}')
            demote_resp = client_a.put(f'/admin/users/{self.admin2.user_id}/role', {'role': 'USER'}, format='json')
            self.assertEqual(demote_resp.status_code, 200)

            b_proceed.set()
            t_b.join(timeout=10)
            self.assertFalse(t_b.is_alive())

        self.assertEqual(b_results, [403])
        user_c.refresh_from_db()
        self.assertEqual(user_c.role, UserRole.USER)
        self.assertGreaterEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 1)
