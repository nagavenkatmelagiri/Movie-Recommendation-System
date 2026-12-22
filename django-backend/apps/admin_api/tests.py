import threading
import urllib.error
from unittest.mock import MagicMock, patch

import django
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection, connections
from django.test import TestCase, TransactionTestCase, override_settings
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
        self.assertEqual((detail.data['messagesSent'], detail.data['messagesReceived']), (1, 0))
        self.assertNotIn('password', str(detail.data))
        self.assertEqual(self.client.get('/admin/users/999999').status_code, 404)

    def test_admins_see_message_counts_but_never_messages(self):
        for sender, receiver in ((self.user1, self.user2), (self.user1, self.user2), (self.user2, self.user1)):
            ChatMessage.objects.create(
                sender=sender,
                sender_name='SECRET-SENDER',
                receiver=receiver,
                receiver_name='SECRET-RECEIVER',
                message='SECRET-TEXT',
                shared_movie=self.movie1,
                shared_movie_title='SECRET-MOVIE',
                shared_movie_genre='SECRET-GENRE',
                shared_movie_poster='SECRET-POSTER',
                shared_list_type='SECRET-LIST',
            )
        uid1, uid2 = self.user1.user_id, self.user2.user_id
        self._auth_as('adm1@example.com')

        detail = self.client.get(f'/admin/users/{uid1}')
        self.assertEqual((detail.data['messagesSent'], detail.data['messagesReceived']), (2, 1))
        self.assertEqual(set(detail.data), {
            'user', 'ratings', 'watchlist', 'followedFriends',
            'messagesSent', 'messagesReceived', 'totalRatings', 'averageRating',
        })
        for url in (f'/admin/users/{uid1}', f'/api/admin/users/{uid1}/', '/admin/users', '/admin/stats', '/admin/health'):
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 200, url)
            self.assertNotIn('SECRET', resp.content.decode(), url)
        self.assertNotIn(self.user2.email, str(detail.data))

        # The chat endpoints refuse admins too, and Django's admin site does not list messages
        for url in (f'/messages/{uid1}/{uid2}', f'/messages/user/{uid1}', f'/api/messages/user/{uid1}/'):
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.assertFalse(admin.site.is_registered(ChatMessage))

        # Users still read their own chats, and nothing stored was changed
        self._auth_as('admu1@example.com')
        own = self.client.get(f'/messages/{uid1}/{uid2}')
        self.assertEqual([m['message'] for m in own.data], ['SECRET-TEXT'] * 3)

    def test_admin_health_reports_real_state(self):
        self.assertEqual(self.client.get('/admin/health').status_code, 401)
        self._auth_as('admu1@example.com')
        self.assertEqual(self.client.get('/admin/health').status_code, 403)

        self._auth_as('adm1@example.com')
        configured = override_settings(ML_SERVICE_BASE_URL='http://ml.test', ML_SERVICE_API_KEY='test-key')
        urlopen = 'apps.movies.ml_client.urllib.request.urlopen'

        def ml_status(**mock_kwargs):
            with configured, patch(urlopen, **mock_kwargs):
                resp = self.client.get('/api/admin/health/')
            self.assertEqual(resp.status_code, 200)
            self.assertNotIn('test-key', resp.content.decode())
            self.assertNotIn('ml.test', resp.content.decode())
            return resp.data['mlService']['status']

        ready = MagicMock()
        ready.__enter__.return_value.status = 200
        self.assertEqual(ml_status(return_value=ready), 'ready')
        self.assertEqual(ml_status(side_effect=urllib.error.HTTPError('u', 503, '', {}, None)), 'model_not_loaded')
        loading = {'X-ML-Model-State': 'loading'}
        self.assertEqual(ml_status(side_effect=urllib.error.HTTPError('u', 503, '', loading, None)), 'model_loading')
        self.assertEqual(ml_status(side_effect=urllib.error.HTTPError('u', 404, '', {}, None)), 'unknown')
        self.assertEqual(ml_status(side_effect=urllib.error.URLError('refused')), 'unreachable')
        self.assertEqual(ml_status(side_effect=TimeoutError()), 'unreachable')

        with override_settings(ML_SERVICE_BASE_URL='', ML_SERVICE_API_KEY=''):
            data = self.client.get('/admin/health').data
        self.assertEqual(data['mlService'], {'status': 'not_configured'})
        self.assertEqual(data['database']['status'], 'ok')
        with connection.cursor() as cursor:
            cursor.execute('SHOW server_version')
            self.assertEqual(data['database']['version'], cursor.fetchone()[0])
        self.assertEqual(data['api'], {'status': 'ok', 'version': django.get_version()})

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

    def test_concurrent_self_demotion_preserves_last_admin(self):
        from apps.admin_api import views as admin_views

        self.assertEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 2)
        token1 = self._get_token('con_adm1@example.com')
        token2 = self._get_token('con_adm2@example.com')

        barrier = threading.Barrier(2)
        results = []
        orig_lock_helper = admin_views._lock_admins_and_target_user

        def synchronized_lock_helper(actor_id, target_uid):
            # Both requests have already passed DRF auth and IsAdminRole before entering the lock helper
            barrier.wait(timeout=10)
            return orig_lock_helper(actor_id, target_uid)

        def worker(token, target_id):
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
                resp = client.put(f'/admin/users/{target_id}/role', {'role': 'USER'}, format='json')
                results.append(resp.status_code)
            finally:
                connections.close_all()

        with patch.object(admin_views, '_lock_admins_and_target_user', side_effect=synchronized_lock_helper):
            t1 = threading.Thread(target=worker, args=(token1, self.admin1.user_id))
            t2 = threading.Thread(target=worker, args=(token2, self.admin2.user_id))
            t1.start()
            t2.start()
            t1.join(timeout=15)
            t2.join(timeout=15)
            self.assertFalse(t1.is_alive())
            self.assertFalse(t2.is_alive())

        self.assertEqual(len(results), 2)
        self.assertEqual(results.count(200), 1, f"Expected exactly 1 self-demotion success, got {results}")
        self.assertEqual(results.count(400), 1, f"Expected exactly 1 last-admin 400 rejection, got {results}")
        self.assertEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 1)

    def test_concurrent_self_deletion_preserves_last_admin(self):
        from apps.admin_api import views as admin_views

        self.assertEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 2)
        token1 = self._get_token('con_adm1@example.com')
        token2 = self._get_token('con_adm2@example.com')

        barrier = threading.Barrier(2)
        results = []
        orig_lock_helper = admin_views._lock_admins_and_target_user

        def synchronized_lock_helper(actor_id, target_uid):
            # Both requests have already passed DRF auth and IsAdminRole before entering the lock helper
            barrier.wait(timeout=10)
            return orig_lock_helper(actor_id, target_uid)

        def worker(token, target_id):
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
                resp = client.delete(f'/admin/users/{target_id}')
                results.append(resp.status_code)
            finally:
                connections.close_all()

        with patch.object(admin_views, '_lock_admins_and_target_user', side_effect=synchronized_lock_helper):
            t1 = threading.Thread(target=worker, args=(token1, self.admin1.user_id))
            t2 = threading.Thread(target=worker, args=(token2, self.admin2.user_id))
            t1.start()
            t2.start()
            t1.join(timeout=15)
            t2.join(timeout=15)
            self.assertFalse(t1.is_alive())
            self.assertFalse(t2.is_alive())

        self.assertEqual(len(results), 2)
        self.assertEqual(results.count(204), 1, f"Expected exactly 1 self-deletion success, got {results}")
        self.assertEqual(results.count(400), 1, f"Expected exactly 1 last-admin 400 rejection, got {results}")
        self.assertEqual(User.objects.filter(role=UserRole.ADMIN, is_active=True).count(), 1)

    def test_forced_postgresql_row_lock_wait_verified_via_pg_locks(self):
        import time
        from django.db import connection, transaction
        from apps.admin_api import views as admin_views

        user_c = User.objects.create_user(email='con_lock_user@example.com', password='StrongPass!2026', name='Lock User')
        token1 = self._get_token('con_adm1@example.com')

        worker_entered_lock = threading.Event()
        worker_pid_holder = []
        worker_results = []
        orig_lock_helper = admin_views._lock_admins_and_target_user

        def instrumented_lock_helper(actor_id, target_uid):
            with connection.cursor() as cur:
                cur.execute("SELECT pg_backend_pid()")
                worker_pid_holder.append(cur.fetchone()[0])
            worker_entered_lock.set()
            return orig_lock_helper(actor_id, target_uid)

        def worker():
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f'Bearer {token1}')
                resp = client.put(f'/admin/users/{user_c.user_id}/role', {'role': 'ADMIN'}, format='json')
                worker_results.append(resp.status_code)
            finally:
                connections.close_all()

        t_worker = None
        lock_wait_observed = None
        with patch.object(admin_views, '_lock_admins_and_target_user', side_effect=instrumented_lock_helper):
            try:
                with transaction.atomic():
                    # Lock all active ADMIN rows on the main connection in deterministic order
                    list(
                        User.objects.select_for_update()
                        .filter(role=UserRole.ADMIN, is_active=True)
                        .order_by('user_id')
                    )

                    t_worker = threading.Thread(target=worker)
                    t_worker.start()

                    self.assertTrue(worker_entered_lock.wait(timeout=10), 'Worker did not reach lock helper in time')
                    self.assertEqual(len(worker_pid_holder), 1)
                    worker_pid = worker_pid_holder[0]

                    deadline = time.monotonic() + 5.0
                    with connection.cursor() as cur:
                        while time.monotonic() < deadline:
                            cur.execute(
                                """
                                SELECT a.wait_event_type, a.wait_event, a.state, l.locktype, l.mode, l.granted
                                FROM pg_stat_activity a
                                JOIN pg_locks l ON l.pid = a.pid
                                WHERE a.pid = %s AND NOT l.granted
                                """,
                                [worker_pid],
                            )
                            row = cur.fetchone()
                            if row is not None and row[0] == 'Lock':
                                lock_wait_observed = row
                                break
                            time.sleep(0.05)
            finally:
                if t_worker is not None:
                    t_worker.join(timeout=10)
                    self.assertFalse(t_worker.is_alive())

        self.assertIsNotNone(lock_wait_observed, 'PostgreSQL did not report an ungranted Lock wait for the worker PID')
        self.assertEqual(lock_wait_observed[0], 'Lock')
        self.assertFalse(lock_wait_observed[5])
        self.assertEqual(worker_results, [200])
        user_c.refresh_from_db()
        self.assertEqual(user_c.role, UserRole.ADMIN)
