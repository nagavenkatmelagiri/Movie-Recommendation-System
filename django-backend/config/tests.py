import os
import subprocess
import sys

from django.conf import settings
from django.test import SimpleTestCase


class E2ESettingsTests(SimpleTestCase):
    def load(self, name):
        env = {
            **os.environ, 'E2E_DATABASE_NAME': name, 'E2E_FRONTEND_ORIGIN': 'http://127.0.0.1:1',
            'E2E_ML_URL': 'http://127.0.0.1:1', 'E2E_ML_KEY': 'x',
        }
        return subprocess.run(
            [sys.executable, '-c', 'import config.e2e_settings as s; print(s.DATABASES["default"]["NAME"])'],
            cwd=settings.BASE_DIR, env=env, capture_output=True, text=True,
        )

    def test_browser_tests_refuse_any_database_that_is_not_temporary(self):
        for name in ('', 'movie_recommendation_django', 'postgres', 'moviezone_e2e_', 'x_moviezone_e2e_1'):
            result = self.load(name)
            self.assertNotEqual(result.returncode, 0, name)
            self.assertIn('temporary moviezone_e2e_', result.stderr)
        self.assertEqual(self.load('moviezone_e2e_abc1').stdout.strip(), 'moviezone_e2e_abc1')


class ProductionSettingsTests(SimpleTestCase):
    GOOD = {
        'DEBUG': 'False', 'DJANGO_SECRET_KEY': 'k3y' + 'abcdefghij0123456789' * 3, 'ALLOWED_HOSTS': 'api.example.com',
        'DATABASE_URL': 'postgres://u:p@127.0.0.1:1/none', 'CORS_ALLOWED_ORIGINS': 'https://example.com',
        'CSRF_TRUSTED_ORIGINS': 'https://api.example.com', 'HTTPS_ONLY': 'True', 'TRUSTED_PROXIES': '1',
        'HSTS_SECONDS': '31536000', 'HSTS_INCLUDE_SUBDOMAINS': 'True', 'HSTS_PRELOAD': 'True',
        'DJANGO_SETTINGS_MODULE': 'config.settings',
    }

    def run_python(self, code, **changes):
        return subprocess.run(
            [sys.executable, '-c', code], cwd=settings.BASE_DIR, env={**os.environ, **self.GOOD, **changes},
            capture_output=True, text=True,
        )

    def test_refuses_to_start_with_unsafe_settings(self):
        load = 'import config.settings'
        self.assertEqual(self.run_python(load).returncode, 0)
        for changes, message in (
            ({'DJANGO_SECRET_KEY': ''}, 'DJANGO_SECRET_KEY'),
            ({'DJANGO_SECRET_KEY': 'generate-a-secure-random-key-here'}, 'not safe'),
            ({'DJANGO_SECRET_KEY': 'django-insecure-' + self.GOOD['DJANGO_SECRET_KEY']}, 'not safe'),
            ({'DJANGO_SECRET_KEY': 'a' * 60}, 'not safe'),
            ({'ALLOWED_HOSTS': ''}, 'ALLOWED_HOSTS'),
            ({'ALLOWED_HOSTS': '*'}, 'ALLOWED_HOSTS'),
        ):
            result = self.run_python(load, **changes)
            self.assertNotEqual(result.returncode, 0, changes)
            self.assertIn(message, result.stderr)
            if changes.get('DJANGO_SECRET_KEY'):
                self.assertNotIn(changes['DJANGO_SECRET_KEY'], result.stderr.replace("'", ''))
        # Development keeps working with an insecure key and no HTTPS
        dev = {'DEBUG': 'True', 'DJANGO_SECRET_KEY': 'django-insecure-x', 'HTTPS_ONLY': '', 'TRUSTED_PROXIES': '0'}
        code = load + ' as s; print(hasattr(s, "SECURE_SSL_REDIRECT"), "whitenoise" in str(s.MIDDLEWARE))'
        self.assertEqual(self.run_python(code, **dev).stdout.strip(), 'False False')

    def test_deployment_check_has_no_warnings(self):
        result = subprocess.run(
            [sys.executable, 'manage.py', 'check', '--deploy', '--fail-level', 'WARNING'],
            cwd=settings.BASE_DIR, env={**os.environ, **self.GOOD}, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_https_redirect_headers_and_static_files(self):
        result = self.run_python('''
import tempfile, django
from django.conf import settings
django.setup()
settings.STATIC_ROOT = tempfile.mkdtemp()
from django.core.management import call_command
call_command('collectstatic', verbosity=0, interactive=False)
from django.test import Client
c = Client(headers={'host': 'api.example.com'})
https = {'X-Forwarded-Proto': 'https'}
r = c.get('/auth/me'); print(r.status_code, r.get('Location'))
print(c.get('/health').status_code)
r = c.get('/auth/me', headers=https); print(r.status_code, r['Strict-Transport-Security'])
print("frame-ancestors 'none'" in r['Content-Security-Policy'])
print(c.get('/static/admin/css/base.css', headers=https).status_code)
print(c.get('/health', headers={'host': 'evil.example'}).status_code)
''')
        self.assertEqual(result.stdout.splitlines(), [
            '301 https://api.example.com/auth/me', '200', '401 max-age=31536000; includeSubDomains; preload', 'True',
            '200', '400',
        ], result.stderr)
