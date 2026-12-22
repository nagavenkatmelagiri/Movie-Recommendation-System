import os
from pathlib import Path
from datetime import timedelta
import dj_database_url
from django.core.exceptions import ImproperlyConfigured
from django.utils.csp import CSP

BASE_DIR = Path(__file__).resolve().parent.parent

try:
    from dotenv import load_dotenv
    load_dotenv(BASE_DIR / '.env')
except ImportError:
    pass

SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY')
if not SECRET_KEY:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY environment variable is missing.")



def env_flag(name, default):
    return os.environ.get(name, str(default)).strip().lower() == 'true'


def env_list(name):
    return [item.strip() for item in os.environ.get(name, '').split(',') if item.strip()]


DEBUG = os.environ.get('DEBUG', 'False') == 'True'

# Like Django's own deployment check, but this stops the server from starting. 43 characters hold
# 256 random bits in base64, which is what hosting services generate; Django's check asks for 50.
if not DEBUG and (
    len(SECRET_KEY) < 43 or len(set(SECRET_KEY)) < 5 or SECRET_KEY.startswith('django-insecure-')
):
    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY is not safe for production. Use a random key of at least 43 characters, or set "
        "DEBUG=True for local development."
    )

ALLOWED_HOSTS = env_list('ALLOWED_HOSTS')
if not DEBUG and '*' in ALLOWED_HOSTS:
    raise ImproperlyConfigured("ALLOWED_HOSTS must name the hosts of this site, not '*'.")
if not ALLOWED_HOSTS:
    if not DEBUG:
        raise ImproperlyConfigured("ALLOWED_HOSTS must be set.")
    ALLOWED_HOSTS = ['localhost', '127.0.0.1']

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    
    # Third party apps
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',

    # Local apps
    'apps.accounts',
    'apps.movies',
    'apps.ratings',
    'apps.watchlist',
    'apps.social',
    'apps.chat',
    'apps.admin_api',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

if not DEBUG:
    # In development, runserver serves the static files itself
    MIDDLEWARE.insert(MIDDLEWARE.index('django.middleware.security.SecurityMiddleware') + 1,
                      'whitenoise.middleware.WhiteNoiseMiddleware')
    MIDDLEWARE.append('django.middleware.csp.ContentSecurityPolicyMiddleware')

WSGI_APPLICATION = 'config.wsgi.application'

db_url = os.environ.get('DATABASE_URL')
if not db_url:
    raise ImproperlyConfigured("DATABASE_URL environment variable is missing.")

DATABASES = {
    'default': dj_database_url.parse(db_url)
}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True
STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
if not DEBUG:
    STORAGES = {
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'whitenoise.storage.CompressedStaticFilesStorage'},
    }

# HTTPS. On unless DEBUG is on; HTTPS_ONLY=False is meant for trying a production setup on localhost.
HTTPS_ONLY = env_flag('HTTPS_ONLY', not DEBUG)
if HTTPS_ONLY:
    SECURE_SSL_REDIRECT = True
    SECURE_REDIRECT_EXEMPT = [r'^health/?$']  # health checks come from inside, over plain HTTP
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # Browsers refuse plain HTTP for this long. Raise it (31536000 is a year) once HTTPS works for good.
    SECURE_HSTS_SECONDS = int(os.environ.get('HSTS_SECONDS', '3600'))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = env_flag('HSTS_INCLUDE_SUBDOMAINS', False)
    SECURE_HSTS_PRELOAD = env_flag('HSTS_PRELOAD', False)

# Number of reverse proxies in front of Django. Their X-Forwarded headers are believed only if this
# is set, because without a proxy a visitor could send them and dodge the rate limits.
TRUSTED_PROXIES = int(os.environ.get('TRUSTED_PROXIES', '0'))
if TRUSTED_PROXIES:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

# For the few pages Django serves itself, such as its admin. The website's own policy is in
# react-frontend/nginx.conf.
SECURE_CSP = {
    'default-src': [CSP.SELF],
    'img-src': [CSP.SELF, 'data:'],
    'object-src': [CSP.NONE],
    'base-uri': [CSP.SELF],
    'form-action': [CSP.SELF],
    'frame-ancestors': [CSP.NONE],
}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

AUTH_USER_MODEL = 'accounts.User'

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
    'DEFAULT_THROTTLE_RATES': {
        'auth_login': '10/minute',
        'auth_register': '5/minute',
        'auth_password': '5/minute',
        'profile_picture': '10/minute',
        # A browser tab needs one refresh per 15 minutes, so this leaves room for a shared address
        'auth_refresh': '60/minute',
    },
    'NUM_PROXIES': TRUSTED_PROXIES,
}

# Rate limits are counted in this cache, which belongs to one process. Run a single server process
# with threads, or the limits multiply. The default of 300 entries would drop counters early.
CACHES = {
    'default': {
        'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
        'OPTIONS': {'MAX_ENTRIES': 10000},
    },
}

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=15),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'AUTH_HEADER_TYPES': ('Bearer',),
    'USER_ID_FIELD': 'user_id',
    'USER_ID_CLAIM': 'user_id',
}

# For fetch_posters. Only Django uses it; browsers never get it.
TMDB_API_KEY = os.environ.get('TMDB_API_KEY', '').strip()

CORS_ALLOWED_ORIGINS = env_list('CORS_ALLOWED_ORIGINS')
# Needed for the Django admin behind an HTTPS proxy, such as https://api.example.com
CSRF_TRUSTED_ORIGINS = env_list('CSRF_TRUSTED_ORIGINS')

# Everything goes to the console. Messages hold categories, status codes and paths, never tokens,
# passwords, search terms or chat text.
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'plain': {'format': '{asctime} {levelname} {name} {message}', 'style': '{'}},
    'handlers': {'console': {'class': 'logging.StreamHandler', 'formatter': 'plain'}},
    'root': {'handlers': ['console'], 'level': 'WARNING'},
    'loggers': {
        'django': {'handlers': ['console'], 'level': 'INFO', 'propagate': False},
        'apps': {'handlers': ['console'], 'level': os.environ.get('LOG_LEVEL', 'INFO').upper(), 'propagate': False},
    },
}

# Phase 7: Internal FastAPI ML Service Configuration
ML_SERVICE_BASE_URL = os.environ.get('ML_SERVICE_BASE_URL', '').strip()
ML_SERVICE_API_KEY = os.environ.get('ML_SERVICE_API_KEY', '').strip()
ML_SERVICE_TIMEOUT_SECONDS = float(os.environ.get('ML_SERVICE_TIMEOUT_SECONDS', '5.0'))
# On free hosting the service goes to sleep: say "warming up" when it does not answer
ML_SERVICE_SLEEPS = env_flag('ML_SERVICE_SLEEPS', False)
