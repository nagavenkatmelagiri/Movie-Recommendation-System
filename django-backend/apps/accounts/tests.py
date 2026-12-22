from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import authenticate, get_user_model
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.urls import reverse
from rest_framework import serializers as drf_serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate
from rest_framework.views import APIView
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from apps.accounts.models import UserRole
from apps.accounts.permissions import IsAdminRole
from apps.accounts.views import RegisterSerializer

User = get_user_model()


class _DummyAdminView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def get(self, request):
        return Response({'ok': True})


class AuthTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.register_url = reverse('auth_register')
        self.spring_register_url = reverse('spring_auth_register')
        self.login_url = reverse('spring_auth_login')
        self.api_login_url = reverse('token_obtain_pair')
        self.refresh_url = reverse('spring_auth_refresh')
        self.logout_url = reverse('spring_auth_logout')
        self.me_url = reverse('spring_auth_me')
        self.health_url = reverse('health')

    def test_health_endpoint(self):
        response = self.client.get(self.health_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})
        root_health = self.client.get('/health')
        self.assertEqual(root_health.status_code, 200)

    def test_registration_creates_user_role_by_default(self):
        response = self.client.post(self.register_url, {
            'email': 'test@example.com',
            'password': 'StrongPass!2026',
            'name': 'Test User',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email='test@example.com')
        self.assertEqual(user.role, UserRole.USER)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertTrue(user.check_password('StrongPass!2026'))
        self.assertNotEqual(user.password, 'StrongPass!2026')

    def test_spring_register_endpoint_compatibility_and_defaults(self):
        resp = self.client.post('/auth/register', {
            'email': 'SpringUser@Example.com',
            'password': 'StrongPass!2026',
            'role': 'ADMIN',
        }, format='json')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.content.decode('utf-8'), 'User registered successfully')
        user = User.objects.get(email='springuser@example.com')
        self.assertEqual(user.name, 'User')
        self.assertEqual(user.role, UserRole.USER)

        # Duplicate on Spring-compatible route returns 409 Conflict
        dup = self.client.post('/auth/register', {
            'email': 'springuser@example.com',
            'password': 'StrongPass!2026',
            'name': 'Dup',
        }, format='json')
        self.assertEqual(dup.status_code, 409)

    def test_registration_missing_email_or_password(self):
        no_email = self.client.post(self.spring_register_url, {
            'password': 'StrongPass!2026',
            'name': 'No Email',
        }, format='json')
        self.assertEqual(no_email.status_code, 400)

        no_pw = self.client.post(self.spring_register_url, {
            'email': 'nopw@example.com',
            'name': 'No Password',
        }, format='json')
        self.assertEqual(no_pw.status_code, 400)

    def test_registration_with_role_admin_still_creates_user(self):
        response = self.client.post(self.register_url, {
            'email': 'attacker1@example.com',
            'password': 'StrongPass!2026',
            'name': 'Attacker 1',
            'role': 'ADMIN',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email='attacker1@example.com')
        self.assertEqual(user.role, UserRole.USER)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

    def test_registration_with_role_superuser_still_creates_user(self):
        response = self.client.post(self.register_url, {
            'email': 'attacker2@example.com',
            'password': 'StrongPass!2026',
            'name': 'Attacker 2',
            'role': 'SUPERUSER',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email='attacker2@example.com')
        self.assertEqual(user.role, UserRole.USER)

    def test_registration_cannot_set_is_staff_or_is_superuser(self):
        response = self.client.post(self.register_url, {
            'email': 'attacker3@example.com',
            'password': 'StrongPass!2026',
            'name': 'Attacker 3',
            'is_staff': True,
            'is_superuser': True,
        }, format='json')
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email='attacker3@example.com')
        self.assertEqual(user.role, UserRole.USER)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

    def test_create_superuser_sets_admin_role_and_validates_flags(self):
        admin = User.objects.create_superuser(email='Admin@Example.com', password='StrongPass!2026')
        self.assertEqual(admin.email, 'admin@example.com')
        self.assertEqual(admin.role, UserRole.ADMIN)
        self.assertTrue(admin.is_staff)
        self.assertTrue(admin.is_superuser)

        with self.assertRaises(ValueError):
            User.objects.create_superuser(email='bad1@example.com', password='StrongPass!2026', is_staff=False)
        with self.assertRaises(ValueError):
            User.objects.create_superuser(email='bad2@example.com', password='StrongPass!2026', is_superuser=False)

    def test_user_role_database_constraint_rejects_invalid_role(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.create_user(email='badrole@example.com', password='StrongPass!2026', role='SUPERUSER')

    def test_duplicate_registration_case_insensitive_and_whitespace(self):
        r1 = self.client.post(self.register_url, {
            'email': 'alice@example.com',
            'password': 'StrongPass!2026',
            'name': 'Alice',
        }, format='json')
        self.assertEqual(r1.status_code, 201)

        r2 = self.client.post(self.register_url, {
            'email': 'ALICE@EXAMPLE.COM',
            'password': 'StrongPass!2026',
            'name': 'Alice Upper',
        }, format='json')
        self.assertEqual(r2.status_code, 400)
        self.assertIn('email', r2.data)

        r3 = self.client.post(self.register_url, {
            'email': '  Alice@example.com  ',
            'password': 'StrongPass!2026',
            'name': 'Alice Whitespace',
        }, format='json')
        self.assertEqual(r3.status_code, 400)
        self.assertIn('email', r3.data)

        self.assertEqual(User.objects.filter(email__iexact='alice@example.com').count(), 1)

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.bulk_create([
                    User(email='ALICE@example.com', password='pw', role=UserRole.USER)
                ])

    def test_mixed_case_email_authentication_flow(self):
        reg = self.client.post(self.register_url, {
            'email': 'Alice@x.com',
            'password': 'StrongPass!2026',
            'name': 'Alice X',
        }, format='json')
        self.assertEqual(reg.status_code, 201)
        self.assertTrue(User.objects.filter(email='alice@x.com').exists())
        self.assertFalse(User.objects.filter(email='Alice@x.com').exists())

        for variant in ('Alice@x.com', 'ALICE@X.COM', 'alice@x.com'):
            auth_user = authenticate(username=variant, password='StrongPass!2026')
            self.assertIsNotNone(auth_user, f"authenticate() failed for {variant}")
            self.assertEqual(auth_user.email, 'alice@x.com')

            login_resp = self.client.post(self.login_url, {
                'email': variant,
                'password': 'StrongPass!2026',
            }, format='json')
            self.assertEqual(login_resp.status_code, 200, f"Login failed for {variant}")
            self.assertIn('token', login_resp.data)
            self.assertEqual(login_resp.data['tokenType'], 'Bearer')
            self.assertIn('refreshToken', login_resp.data)

        self.assertIsNone(authenticate(username='Alice@x.com', password='WrongPassword!'))

    def test_login_response_shape_claims_inactive_and_generic_errors(self):
        user = User.objects.create_user(email='loginuser@example.com', password='StrongPass!2026', name='Login User')
        resp = self.client.post('/auth/login', {
            'email': 'loginuser@example.com',
            'password': 'StrongPass!2026',
        }, format='json')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(set(resp.data.keys()), {'token', 'tokenType', 'userId', 'name', 'email', 'role', 'picture', 'refreshToken'})
        self.assertEqual(resp.data['tokenType'], 'Bearer')
        self.assertEqual(resp.data['userId'], user.user_id)
        self.assertEqual(resp.data['name'], 'Login User')
        self.assertEqual(resp.data['email'], 'loginuser@example.com')
        self.assertEqual(resp.data['role'], UserRole.USER)
        self.assertNotIn('password', resp.data)

        decoded = AccessToken(resp.data['token'])
        self.assertEqual(str(decoded['user_id']), str(user.user_id))

        # Wrong password, unknown email, and inactive user all return identical generic error
        wrong_pw = self.client.post(self.login_url, {
            'email': 'loginuser@example.com',
            'password': 'WrongPassword!123',
        }, format='json')
        unknown = self.client.post(self.login_url, {
            'email': 'nobody@example.com',
            'password': 'StrongPass!2026',
        }, format='json')
        user.is_active = False
        user.save()
        inactive = self.client.post(self.login_url, {
            'email': 'loginuser@example.com',
            'password': 'StrongPass!2026',
        }, format='json')

        for r in (wrong_pw, unknown, inactive):
            self.assertEqual(r.status_code, 401)
            self.assertEqual(r.data['detail'], 'Invalid email or password.')

    def test_password_validation_enforced_on_registration(self):
        for weak in ('123', 'password'):
            resp = self.client.post(self.register_url, {
                'email': f'weak_{weak}@example.com',
                'password': weak,
                'name': 'Weak User',
            }, format='json')
            self.assertEqual(resp.status_code, 400)
            self.assertIn('password', resp.data)

        ok_resp = self.client.post(self.register_url, {
            'email': 'strong@example.com',
            'password': 'StrongPass!2026',
            'name': 'Strong User',
        }, format='json')
        self.assertEqual(ok_resp.status_code, 201)

    def test_concurrent_duplicate_registration_real_postgres_race(self):
        serializer = RegisterSerializer(data={
            'email': 'Race@example.com',
            'password': 'StrongPass!2026',
            'name': 'Race 1',
        })
        self.assertTrue(serializer.is_valid())
        User.objects.create_user(email='race@example.com', password='StrongPass!2026', name='Winner')

        with self.assertRaises(drf_serializers.ValidationError) as ctx:
            serializer.save()
        self.assertIn('email', ctx.exception.detail)
        self.assertEqual(User.objects.filter(email__iexact='race@example.com').count(), 1)

        orig_validate_email = RegisterSerializer.validate_email

        def racing_validate_email(ser_self, value):
            normalized = orig_validate_email(ser_self, value)
            User.objects.create_user(email='RACE2@example.com', password='StrongPass!2026', name='API Winner')
            return normalized

        with patch.object(RegisterSerializer, 'validate_email', racing_validate_email):
            resp = self.client.post(self.register_url, {
                'email': 'race2@example.com',
                'password': 'StrongPass!2026',
                'name': 'API Loser',
            }, format='json')

        self.assertEqual(resp.status_code, 400)
        self.assertIn('email', resp.data)
        self.assertNotIn('duplicate key', str(resp.data).lower())
        self.assertEqual(User.objects.filter(email__iexact='race2@example.com').count(), 1)

    def test_unrelated_integrity_error_is_not_masked_as_duplicate_email(self):
        class FakePgError(Exception):
            pgcode = '23502'
            diag = SimpleNamespace(constraint_name='some_other_constraint')

        err = IntegrityError('unrelated constraint failure')
        err.__cause__ = FakePgError()

        serializer = RegisterSerializer(data={
            'email': 'other@example.com',
            'password': 'StrongPass!2026',
            'name': 'Other User',
        })
        self.assertTrue(serializer.is_valid())
        with patch('apps.accounts.views.User.objects.create_user', side_effect=err):
            with self.assertRaises(IntegrityError):
                serializer.save()

    def test_refresh_token_rotation_and_blacklist(self):
        user = User.objects.create_user(email='refresh@example.com', password='StrongPass!2026', name='Refresh')
        login_resp = self.client.post(self.login_url, {
            'email': 'refresh@example.com',
            'password': 'StrongPass!2026',
        }, format='json')
        old_refresh = login_resp.data['refreshToken']
        access_token = login_resp.data['token']

        # Valid refresh rotates token
        ref_resp = self.client.post('/auth/refresh', {'refreshToken': old_refresh}, format='json')
        self.assertEqual(ref_resp.status_code, 200)
        self.assertIn('token', ref_resp.data)
        self.assertEqual(ref_resp.data['tokenType'], 'Bearer')
        new_refresh = ref_resp.data['refreshToken']
        self.assertNotEqual(new_refresh, old_refresh)

        # Old rotated refresh token is blacklisted and cannot be reused
        reuse_resp = self.client.post(self.refresh_url, {'refreshToken': old_refresh}, format='json')
        self.assertEqual(reuse_resp.status_code, 401)

        # Access token cannot be used as refresh token
        access_as_refresh = self.client.post(self.refresh_url, {'refreshToken': access_token}, format='json')
        self.assertEqual(access_as_refresh.status_code, 401)

        # Invalid refresh token rejected
        invalid_resp = self.client.post(self.refresh_url, {'refreshToken': 'not-a-jwt'}, format='json')
        self.assertEqual(invalid_resp.status_code, 401)

        # Expired refresh token rejected
        expired_token = RefreshToken.for_user(user)
        expired_token.set_exp(lifetime=timedelta(seconds=-10))
        expired_resp = self.client.post(self.refresh_url, {'refreshToken': str(expired_token)}, format='json')
        self.assertEqual(expired_resp.status_code, 401)

    def test_logout_blacklists_refresh_token_and_prevents_reuse(self):
        User.objects.create_user(email='logout@example.com', password='StrongPass!2026', name='Logout User')
        login_resp = self.client.post(self.login_url, {
            'email': 'logout@example.com',
            'password': 'StrongPass!2026',
        }, format='json')
        access_token = login_resp.data['token']
        refresh_token = login_resp.data['refreshToken']

        # Unauthenticated logout rejected
        unauth = self.client.post(self.logout_url, {'refreshToken': refresh_token}, format='json')
        self.assertEqual(unauth.status_code, 401)

        # Authenticated logout succeeds
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access_token}')
        out_resp = self.client.post('/auth/logout', {'refreshToken': refresh_token}, format='json')
        self.assertEqual(out_resp.status_code, 200)

        # Blacklisted refresh token cannot be used to refresh
        self.client.credentials()
        reuse = self.client.post(self.refresh_url, {'refreshToken': refresh_token}, format='json')
        self.assertEqual(reuse.status_code, 401)

        # Malformed refresh token on logout handled safely
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access_token}')
        bad_out = self.client.post(self.logout_url, {'refreshToken': 'bad.token.value'}, format='json')
        self.assertEqual(bad_out.status_code, 400)

        # Already-blacklisted refresh token rejected safely on logout
        already_out = self.client.post(self.logout_url, {'refreshToken': refresh_token}, format='json')
        self.assertEqual(already_out.status_code, 400)

    def test_logout_rejects_another_users_refresh_token_without_blacklisting(self):
        User.objects.create_user(email='usera@example.com', password='StrongPass!2026', name='User A')
        User.objects.create_user(email='userb@example.com', password='StrongPass!2026', name='User B')

        login_a = self.client.post(self.login_url, {'email': 'usera@example.com', 'password': 'StrongPass!2026'}, format='json')
        login_b = self.client.post(self.login_url, {'email': 'userb@example.com', 'password': 'StrongPass!2026'}, format='json')

        token_a = login_a.data['token']
        refresh_b = login_b.data['refreshToken']
        before_count = BlacklistedToken.objects.count()

        # User A attempts to revoke User B's refresh token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token_a}')
        resp = self.client.post('/auth/logout', {'refreshToken': refresh_b}, format='json')
        self.assertEqual(resp.status_code, 403)
        self.assertNotIn('userb@example.com', str(resp.data))
        self.assertEqual(BlacklistedToken.objects.count(), before_count)

        # User B can still refresh using their token
        self.client.credentials()
        ref_b = self.client.post(self.refresh_url, {'refreshToken': refresh_b}, format='json')
        self.assertEqual(ref_b.status_code, 200)
        self.assertIn('token', ref_b.data)

    def test_logout_rejects_refresh_token_missing_user_id_claim(self):
        user_a = User.objects.create_user(email='claim_a@example.com', password='StrongPass!2026', name='Claim A')
        login_a = self.client.post(self.login_url, {'email': 'claim_a@example.com', 'password': 'StrongPass!2026'}, format='json')
        token_a = login_a.data['token']

        # Validly signed refresh token without user_id claim
        no_uid_refresh = RefreshToken.for_user(user_a)
        del no_uid_refresh['user_id']
        before_count = BlacklistedToken.objects.count()

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token_a}')
        resp = self.client.post(self.logout_url, {'refreshToken': str(no_uid_refresh)}, format='json')
        self.assertEqual(resp.status_code, 403)
        self.assertEqual(BlacklistedToken.objects.count(), before_count)

    def test_logout_rejects_expired_refresh_token(self):
        user = User.objects.create_user(email='exp_logout@example.com', password='StrongPass!2026', name='Exp Logout')
        login_resp = self.client.post(self.login_url, {'email': 'exp_logout@example.com', 'password': 'StrongPass!2026'}, format='json')
        access_token = login_resp.data['token']

        expired_refresh = RefreshToken.for_user(user)
        expired_refresh.set_exp(lifetime=timedelta(seconds=-10))

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access_token}')
        resp = self.client.post(self.logout_url, {'refreshToken': str(expired_refresh)}, format='json')
        self.assertEqual(resp.status_code, 400)

    def test_me_endpoint_returns_safe_own_profile_only(self):
        user1 = User.objects.create_user(email='me1@example.com', password='StrongPass!2026', name='Me One')
        user2 = User.objects.create_user(email='me2@example.com', password='StrongPass!2026', name='Me Two')

        unauth = self.client.get(self.me_url)
        self.assertEqual(unauth.status_code, 401)

        login_resp = self.client.post(self.login_url, {
            'email': 'me1@example.com',
            'password': 'StrongPass!2026',
        }, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login_resp.data['token']}")

        # Even if userId query param is passed, /auth/me only returns authenticated request.user
        me_resp = self.client.get(f'/auth/me?userId={user2.user_id}')
        self.assertEqual(me_resp.status_code, 200)
        self.assertEqual(set(me_resp.data.keys()), {'userId', 'name', 'email', 'role', 'picture'})
        self.assertEqual(me_resp.data['userId'], user1.user_id)
        self.assertEqual(me_resp.data['email'], 'me1@example.com')
        self.assertNotIn('password', me_resp.data)
        self.assertNotIn('is_superuser', me_resp.data)

    def test_is_admin_role_permission_uses_current_db_role(self):
        factory = APIRequestFactory()
        view = _DummyAdminView.as_view()

        # Unauthenticated denied
        req_unauth = factory.get('/dummy-admin/')
        self.assertEqual(view(req_unauth).status_code, 401)

        # Ordinary USER denied
        user = User.objects.create_user(email='perm@example.com', password='StrongPass!2026', name='Perm User')
        login_resp = self.client.post(self.login_url, {
            'email': 'perm@example.com',
            'password': 'StrongPass!2026',
        }, format='json')
        old_jwt = login_resp.data['token']

        self.assertEqual(
            self._call_admin_view_with_jwt(view, old_jwt).status_code,
            403,
        )

        # Promote user in DB -> same old JWT now reflects ADMIN role via DB lookup
        user.role = UserRole.ADMIN
        user.save()
        self.assertEqual(
            self._call_admin_view_with_jwt(view, old_jwt).status_code,
            200,
        )

        # Demote user in DB -> same old JWT is immediately denied again
        user.role = UserRole.USER
        user.save()
        self.assertEqual(
            self._call_admin_view_with_jwt(view, old_jwt).status_code,
            403,
        )

    def _call_admin_view_with_jwt(self, view, jwt_token):
        factory = APIRequestFactory()
        req = factory.get('/dummy-admin/', HTTP_AUTHORIZATION=f'Bearer {jwt_token}')
        return view(req)

    def test_refresh_for_deleted_user_returns_401(self):
        user = User.objects.create_user(email='gone@example.com', password='StrongPass!2026', name='Gone')
        login = self.client.post(self.login_url, {'email': 'gone@example.com', 'password': 'StrongPass!2026'}, format='json')
        user.delete()
        for url in (self.refresh_url, '/api/auth/refresh/'):
            resp = self.client.post(url, {'refreshToken': login.data['refreshToken']}, format='json')
            self.assertEqual(resp.status_code, 401)
            self.assertNotIn('token', resp.data)

    def test_login_rate_limiting(self):
        for _ in range(10):
            self.client.post(self.login_url, {
                'email': 'nobody@example.com',
                'password': 'WrongPassword!',
            }, format='json')
        throttled = self.client.post(self.login_url, {
            'email': 'nobody@example.com',
            'password': 'WrongPassword!',
        }, format='json')
        self.assertEqual(throttled.status_code, 429)

    def test_refresh_rate_limit_leaves_room_for_normal_use(self):
        user = User.objects.create_user(email='rl@example.com', password='StrongPass!2026', name='RL')
        token = str(RefreshToken.for_user(user))
        for _ in range(60):
            resp = self.client.post('/auth/refresh', {'refreshToken': token}, format='json')
            self.assertEqual(resp.status_code, 200)
            token = resp.data['refreshToken']
        # A made-up forwarding header does not get around the limit
        resp = self.client.post('/api/auth/refresh/', {'refreshToken': token}, format='json', HTTP_X_FORWARDED_FOR='9.9.9.9')
        self.assertEqual(resp.status_code, 429)
        self.assertEqual(self.client.post(self.login_url, {'email': 'x@example.com', 'password': 'x'}, format='json').status_code, 401)

    def test_user_directory_requires_auth_excludes_inactive_and_omits_credentials(self):
        u_active = User.objects.create_user(email='dir_active@example.com', password='StrongPass!2026', name='Active User')
        User.objects.create_user(email='dir_inactive@example.com', password='StrongPass!2026', name='Inactive User', is_active=False)

        # Unauthenticated rejected on both routes
        self.assertEqual(self.client.get('/users').status_code, 401)
        self.assertEqual(self.client.get('/api/users/').status_code, 401)

        login_resp = self.client.post(self.login_url, {'email': 'dir_active@example.com', 'password': 'StrongPass!2026'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {login_resp.data['token']}")

        # POST /users is not allowed
        self.assertEqual(self.client.post('/users', {'email': 'x@x.com'}, format='json').status_code, 405)

        for url in ('/users', '/api/users/'):
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 200)
            self.assertIsInstance(resp.data, list)
            names = [u['name'] for u in resp.data]
            self.assertIn(u_active.name, names)
            self.assertNotIn('Inactive User', names)
            for row in resp.data:
                self.assertEqual(set(row.keys()), {'userId', 'name', 'picture'})
            self.assertNotIn('@example.com', str(resp.data))
            self.assertNotIn('password', str(resp.data))
            self.assertNotIn('is_superuser', str(resp.data))


class ProfileTests(TestCase):
    PASSWORD = 'StrongPass!2026'

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email='me@example.com', password=self.PASSWORD, name='Old Name')
        self.client = APIClient()
        self.session = self.sign_in()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.session['token']}")

    def sign_in(self, password=PASSWORD):
        return APIClient().post('/auth/login', {'email': 'me@example.com', 'password': password}, format='json').data

    def change(self, current=PASSWORD, new='Another-Pass-77'):
        return self.client.post('/auth/password', {'currentPassword': current, 'newPassword': new}, format='json')

    def refresh(self, token):
        return APIClient().post('/auth/refresh', {'refreshToken': token}, format='json').status_code

    def test_only_the_name_can_be_changed(self):
        resp = self.client.patch('/auth/me', {
            'name': '  New Name ', 'email': 'other@example.com', 'role': 'ADMIN', 'is_staff': True,
        }, format='json')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, {
            'userId': self.user.pk, 'name': 'New Name', 'email': 'me@example.com', 'role': 'USER', 'picture': None,
        })
        self.user.refresh_from_db()
        self.assertEqual((self.user.name, self.user.email, self.user.role, self.user.is_staff),
                         ('New Name', 'me@example.com', 'USER', False))

    def test_a_name_is_required_and_has_a_limit(self):
        for data in ({}, {'name': '   '}, {'name': None}, {'name': 'x' * 256}):
            resp = self.client.patch('/api/auth/me/', data, format='json')
            self.assertEqual(resp.status_code, 400, data)
            self.assertIn('name', resp.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.name, 'Old Name')

    def test_profile_and_password_need_a_session(self):
        guest = APIClient()
        self.assertEqual(guest.patch('/auth/me', {'name': 'x'}, format='json').status_code, 401)
        self.assertEqual(guest.post('/auth/password', {}, format='json').status_code, 401)

    def test_a_new_password_ends_the_other_sessions_only(self):
        elsewhere = self.sign_in()['refreshToken']
        rotated = APIClient().post('/auth/refresh', {'refreshToken': self.sign_in()['refreshToken']}, format='json').data
        other = User.objects.create_user(email='other@example.com', password=self.PASSWORD)
        others_token = str(RefreshToken.for_user(other))

        resp = self.change()
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self.sign_in().get('detail'), 'Invalid email or password.')
        self.assertIn('token', self.sign_in('Another-Pass-77'))
        for token in (elsewhere, rotated['refreshToken'], self.session['refreshToken']):
            self.assertEqual(self.refresh(token), 401)
        self.assertEqual(self.refresh(resp.data['refreshToken']), 200)
        self.assertEqual(self.refresh(others_token), 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")
        self.assertEqual(self.client.get('/auth/me').status_code, 200)

    def test_refused_password_changes_change_nothing(self):
        for current, new, field in (
            ('Wrong-Pass-11', 'Another-Pass-77', 'currentPassword'),
            (self.PASSWORD, self.PASSWORD, 'newPassword'),
            (self.PASSWORD, 'password', 'newPassword'),
            (self.PASSWORD, 'me@example.com', 'newPassword'),
        ):
            resp = self.change(current, new)
            self.assertEqual((resp.status_code, set(resp.data)), (400, {field}), new)
        self.assertEqual(self.refresh(self.session['refreshToken']), 200)
        self.assertIn('token', self.sign_in())

    def test_guessing_the_current_password_is_limited(self):
        for _ in range(5):
            self.assertEqual(self.change('Wrong-Pass-11').status_code, 400)
        self.assertEqual(self.change().status_code, 429)
