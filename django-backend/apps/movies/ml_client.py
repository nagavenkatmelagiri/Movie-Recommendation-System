import json
import logging
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from django.conf import settings
from django.db.models import Avg, Count, FloatField, Value
from django.db.models.functions import Coalesce, Round

from apps.movies.models import Movie
from apps.movies.serializers import MovieSerializer

logger = logging.getLogger('apps.movies.ml_client')


class MLServiceError(Exception):
    """Base error for internal FastAPI ML service communication."""


class MLServiceConfigError(MLServiceError):
    """Raised when ML_SERVICE_BASE_URL or ML_SERVICE_API_KEY is missing or invalid."""


class MLServiceUnavailableError(MLServiceError):
    """Raised when the FastAPI ML service cannot be reached or returns 5xx."""


class MLServiceWarmingUpError(MLServiceUnavailableError):
    """Raised when the FastAPI ML service is running but still loading its model."""


class MLServiceTimeoutError(MLServiceError):
    """Raised when the FastAPI ML service times out."""


class MLServiceBadResponseError(MLServiceError):
    """Raised when the FastAPI ML service returns malformed JSON or an invalid schema."""


def _is_valid_positive_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _error_or_waking_up(error: MLServiceError) -> MLServiceError:
    """On free hosting, no usable answer most likely means that the service is asleep and now starting."""
    if getattr(settings, 'ML_SERVICE_SLEEPS', False):
        return MLServiceWarmingUpError('Upstream ML service is probably waking up.')
    return error


def _is_model_loading(exc: urllib.error.HTTPError) -> bool:
    return exc.code == 503 and (exc.headers or {}).get('X-ML-Model-State') == 'loading'


def _get_config() -> tuple[str, str, float]:
    base_url = str(getattr(settings, 'ML_SERVICE_BASE_URL', '') or '').strip().rstrip('/')
    api_key = str(getattr(settings, 'ML_SERVICE_API_KEY', '') or '').strip()
    timeout_raw = getattr(settings, 'ML_SERVICE_TIMEOUT_SECONDS', 5.0)
    try:
        timeout = float(timeout_raw)
    except (TypeError, ValueError):
        timeout = 5.0
    if timeout <= 0:
        timeout = 5.0

    if not base_url or not (base_url.startswith('http://') or base_url.startswith('https://')):
        raise MLServiceConfigError('ML_SERVICE_BASE_URL is not configured.')
    if not api_key:
        raise MLServiceConfigError('ML_SERVICE_API_KEY is not configured.')

    return base_url, api_key, timeout


def _headers(api_key: str) -> dict[str, str]:
    # Hosting firewalls often block the default name of Python's urllib
    return {'Accept': 'application/json', 'User-Agent': 'MovieZone-API', 'X-ML-Service-Key': api_key}


def check_ml_service_health(timeout: float = 3.0) -> str:
    """
    Ask the FastAPI service for its real state. Returns one of:
    'ready', 'model_loading', 'model_not_loaded', 'unreachable', 'not_configured' or 'unknown'
    (it answered, but not in a way we recognise).
    """
    try:
        base_url, api_key, _ = _get_config()
    except MLServiceConfigError:
        return 'not_configured'

    try:
        req = urllib.request.Request(f'{base_url}/ready', headers=_headers(api_key))
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 'ready' if resp.status == 200 else 'unknown'
    except urllib.error.HTTPError as exc:
        # /ready answers 503 while the service runs without a loaded model.
        if _is_model_loading(exc):
            return 'model_loading'
        return 'model_not_loaded' if exc.code == 503 else 'unknown'
    except OSError:
        return 'unreachable'


def _validate_ml_items(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, dict) and 'recommendations' in payload:
        payload = payload['recommendations']

    if not isinstance(payload, list):
        raise MLServiceBadResponseError('Upstream ML response must be a JSON list.')

    validated: list[dict[str, Any]] = []
    for item in payload:
        if not isinstance(item, dict):
            raise MLServiceBadResponseError('Each ML recommendation item must be an object.')

        movie_id = item.get('movieId')
        if not _is_valid_positive_int(movie_id):
            raise MLServiceBadResponseError('Invalid movieId in upstream ML response.')

        cleaned: dict[str, Any] = {'movieId': movie_id}

        if 'score' in item and item['score'] is not None:
            if isinstance(item['score'], bool) or not isinstance(item['score'], (int, float)):
                raise MLServiceBadResponseError('Invalid score in upstream ML response.')
            cleaned['score'] = float(item['score'])

        if 'matchScore' in item and item['matchScore'] is not None:
            if isinstance(item['matchScore'], bool) or not isinstance(item['matchScore'], (int, float)):
                raise MLServiceBadResponseError('Invalid matchScore in upstream ML response.')
            cleaned['matchScore'] = int(round(item['matchScore']))

        if 'rationale' in item and item['rationale'] is not None:
            if not isinstance(item['rationale'], str):
                raise MLServiceBadResponseError('Invalid rationale in upstream ML response.')
            cleaned['rationale'] = item['rationale']

        if 'reason' in item and item['reason'] is not None:
            if not isinstance(item['reason'], str):
                raise MLServiceBadResponseError('Invalid reason in upstream ML response.')
            cleaned['reason'] = item['reason']

        validated.append(cleaned)

    return validated


def _validate_catalog(payload: Any) -> list[dict[str, Any]]:
    def is_movie(item: Any) -> bool:
        return (
            isinstance(item, dict)
            and _is_valid_positive_int(item.get('movieId'))
            and isinstance(item.get('title'), str)
            and isinstance(item.get('genres'), list)
            and all(isinstance(genre, str) for genre in item['genres'])
            and (item.get('tmdbId') is None or _is_valid_positive_int(item['tmdbId']))
        )

    if not isinstance(payload, list) or not all(is_movie(item) for item in payload):
        raise MLServiceBadResponseError('Upstream ML catalog has an unexpected format.')
    return payload


def _request_json(
    method: str,
    path: str,
    category: str,
    query_params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
    validate: Callable[[Any], list[dict[str, Any]]] = _validate_ml_items,
    min_timeout: float = 0,
) -> list[dict[str, Any]]:
    base_url, api_key, timeout = _get_config()
    timeout = max(timeout, min_timeout)
    url = f'{base_url}{path}'
    if query_params:
        url = f'{url}?{urllib.parse.urlencode(query_params)}'

    headers = _headers(api_key)
    data = None
    if json_body is not None:
        headers['Content-Type'] = 'application/json'
        data = json.dumps(json_body).encode('utf-8')

    req = urllib.request.Request(url=url, data=data, headers=headers, method=method)
    start = time.monotonic()

    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status_code = getattr(resp, 'status', 200)
            raw_bytes = resp.read()
    except (socket.timeout, TimeoutError):
        duration_ms = (time.monotonic() - start) * 1000
        logger.warning('ml_client category=%s outcome=timeout duration_ms=%.2f', category, duration_ms)
        raise _error_or_waking_up(MLServiceTimeoutError('Upstream ML service timed out.'))
    except urllib.error.HTTPError as exc:
        duration_ms = (time.monotonic() - start) * 1000
        logger.warning(
            'ml_client category=%s outcome=http_error upstream_status=%s duration_ms=%.2f',
            category,
            exc.code,
            duration_ms,
        )
        if _is_model_loading(exc):
            raise MLServiceWarmingUpError('Upstream ML service is still loading its model.')
        if 500 <= exc.code < 600:
            error = MLServiceUnavailableError('Upstream ML service unavailable.')
            raise error if exc.code == 500 else _error_or_waking_up(error)
        raise MLServiceBadResponseError('Upstream ML service rejected the request.')
    except urllib.error.URLError as exc:
        duration_ms = (time.monotonic() - start) * 1000
        if isinstance(exc.reason, (socket.timeout, TimeoutError)):
            logger.warning('ml_client category=%s outcome=timeout duration_ms=%.2f', category, duration_ms)
            raise _error_or_waking_up(MLServiceTimeoutError('Upstream ML service timed out.'))
        logger.warning('ml_client category=%s outcome=connection_error duration_ms=%.2f', category, duration_ms)
        raise _error_or_waking_up(MLServiceUnavailableError('Upstream ML service connection failed.'))
    except OSError:
        duration_ms = (time.monotonic() - start) * 1000
        logger.warning('ml_client category=%s outcome=connection_error duration_ms=%.2f', category, duration_ms)
        raise _error_or_waking_up(MLServiceUnavailableError('Upstream ML service connection failed.'))

    try:
        parsed = json.loads(raw_bytes.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        duration_ms = (time.monotonic() - start) * 1000
        logger.warning(
            'ml_client category=%s outcome=invalid_json upstream_status=%s duration_ms=%.2f',
            category,
            status_code,
            duration_ms,
        )
        raise _error_or_waking_up(MLServiceBadResponseError('Upstream ML service returned invalid JSON.'))

    validated = validate(parsed)
    duration_ms = (time.monotonic() - start) * 1000
    logger.info(
        'ml_client category=%s outcome=success upstream_status=%s count=%d duration_ms=%.2f',
        category,
        status_code,
        len(validated),
        duration_ms,
    )
    return validated


def get_recommendations(user_id: int) -> list[dict[str, Any]]:
    """Legacy MovieLens dataset user recommendation endpoint."""
    return _request_json('GET', f'/recommend/{int(user_id)}', category='ml.recommend')


def get_profile_recommendations(
    ratings_payload: list[dict[str, Any]],
    top_n: int = 10,
) -> list[dict[str, Any]]:
    """Request personalized recommendations using the user's real MovieLens-linked ratings."""
    return _request_json(
        'POST',
        '/recommend/profile',
        category='ml.recommend_profile',
        json_body={'ratings': ratings_payload, 'top_n': int(top_n)},
    )


def get_catalog() -> list[dict[str, Any]]:
    """All movies that the service can recommend: movieId (MovieLens), title, genres and tmdbId."""
    return _request_json('GET', '/catalog', category='ml.catalog', validate=_validate_catalog, min_timeout=60)


def search_movies(query: str, limit: int = 30) -> list[dict[str, Any]]:
    return _request_json(
        'GET',
        '/search',
        category='ml.search',
        query_params={'q': query, 'limit': int(limit)},
    )


def ai_recommend(prompt: str, top_n: int = 8) -> list[dict[str, Any]]:
    return _request_json(
        'POST',
        '/ai-recommend',
        category='ml.ai_recommend',
        json_body={'prompt': prompt, 'top_n': int(top_n)},
    )


def enrich_ml_recommendations(ml_items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Resolve ML MovieLens movieId values strictly against Django's Movie.movielens_id
    in a single bulk query, preserving FastAPI's ranking order and discarding unknown
    or deleted MovieLens IDs (never falling back to Django primary key movie_id).
    """
    if not ml_items:
        return []

    ml_ids = [item['movieId'] for item in ml_items]
    movies_qs = (
        Movie.objects.annotate(
            average_rating=Coalesce(
                Round(Avg('ratings__score'), 1),
                Value(0.0),
                output_field=FloatField(),
            ),
            rating_count=Count('ratings'),
        )
        .filter(movielens_id__in=ml_ids)
    )

    by_movielens: dict[int, Movie] = {
        movie.movielens_id: movie
        for movie in movies_qs
        if movie.movielens_id is not None
    }

    enriched: list[dict[str, Any]] = []
    seen_movie_ids: set[int] = set()

    for item in ml_items:
        ml_id = item['movieId']
        movie = by_movielens.get(ml_id)
        if movie is None or movie.movie_id in seen_movie_ids:
            continue

        seen_movie_ids.add(movie.movie_id)
        data = dict(MovieSerializer(movie).data)
        data['genres'] = movie.genre.split('|') if movie.genre else []

        for optional_key in ('score', 'matchScore', 'rationale', 'reason'):
            if optional_key in item:
                data[optional_key] = item[optional_key]

        enriched.append(data)

    return enriched
