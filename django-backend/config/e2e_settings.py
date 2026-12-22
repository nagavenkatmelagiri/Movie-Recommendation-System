"""
Settings for the browser tests in react-frontend/e2e. They only ever use a temporary
database, and refuse to start with any other name.
"""
import os
import re

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F401,F403
from .settings import DATABASES, REST_FRAMEWORK

REAL_DATABASE = DATABASES['default']['NAME']
E2E_DATABASE = os.environ.get('E2E_DATABASE_NAME', '')

if not re.fullmatch(r'moviezone_e2e_[a-z0-9]+', E2E_DATABASE) or E2E_DATABASE == REAL_DATABASE:
    raise ImproperlyConfigured('Browser tests need E2E_DATABASE_NAME to be a temporary moviezone_e2e_... database.')

DATABASES['default']['NAME'] = E2E_DATABASE
DEBUG = False
ALLOWED_HOSTS = ['127.0.0.1']
CORS_ALLOWED_ORIGINS = [os.environ['E2E_FRONTEND_ORIGIN']]
ML_SERVICE_BASE_URL = os.environ['E2E_ML_URL']
ML_SERVICE_API_KEY = os.environ['E2E_ML_KEY']
ML_SERVICE_TIMEOUT_SECONDS = 5.0
# The tests register and log in more often than a person would
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    'DEFAULT_THROTTLE_RATES': dict.fromkeys(REST_FRAMEWORK['DEFAULT_THROTTLE_RATES'], '1000/minute'),
}
