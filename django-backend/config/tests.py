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
