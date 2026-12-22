from django.conf import settings
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.movies.ml_client import (
    MLServiceBadResponseError,
    MLServiceConfigError,
    MLServiceTimeoutError,
    MLServiceUnavailableError,
    MLServiceWarmingUpError,
    ai_recommend,
    enrich_ml_recommendations,
    get_profile_recommendations,
    search_movies,
)
from apps.ratings.models import Rating


def _map_ml_error_response(exc: Exception) -> Response:
    if isinstance(exc, MLServiceConfigError):
        return Response(
            {'detail': 'ML recommendation service is not configured.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if isinstance(exc, MLServiceTimeoutError):
        return Response(
            {'detail': 'ML recommendation service timed out.'},
            status=status.HTTP_504_GATEWAY_TIMEOUT,
        )
    if isinstance(exc, MLServiceWarmingUpError):
        return Response(
            {'detail': 'Recommendations are warming up. ' + (
                'This can take a minute or two, so please try again soon.'
                if settings.ML_SERVICE_SLEEPS else 'Please try again in a few seconds.'
            )},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
            headers={'Retry-After': '5'},
        )
    if isinstance(exc, MLServiceUnavailableError):
        return Response(
            {'detail': 'ML recommendation service is currently unavailable.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if isinstance(exc, MLServiceBadResponseError):
        return Response(
            {'detail': 'Invalid response from ML recommendation service.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )
    return Response(
        {'detail': 'ML recommendation service error.'},
        status=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


class MLUserRecommendationsView(APIView):
    """GET /ml/{userId} — Personalized recommendations for the authenticated user (or ADMIN)."""

    permission_classes = [IsAuthenticated]

    def get(self, request, user_id):
        try:
            parsed_user_id = int(user_id)
        except (TypeError, ValueError):
            return Response(
                {'detail': 'User ID must be a positive integer.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if parsed_user_id <= 0:
            return Response(
                {'detail': 'User ID must be a positive integer.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if request.user.user_id != parsed_user_id and request.user.role != UserRole.ADMIN:
            return Response(
                {'detail': 'You do not have permission to view recommendations for this user.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        ratings_qs = (
            Rating.objects.filter(
                user_id=parsed_user_id,
                movie__movielens_id__isnull=False,
                movie__movielens_id__gt=0,
                score__gte=1,
                score__lte=5,
            )
            .select_related('movie')
            .order_by('movie__movielens_id')[:1000]
        )
        ratings_payload = [
            {'movieId': r.movie.movielens_id, 'rating': float(r.score)}
            for r in ratings_qs
        ]
        if not ratings_payload:
            return Response([], status=status.HTTP_200_OK)

        try:
            ml_items = get_profile_recommendations(ratings_payload)
        except (
            MLServiceConfigError,
            MLServiceTimeoutError,
            MLServiceUnavailableError,
            MLServiceBadResponseError,
        ) as exc:
            return _map_ml_error_response(exc)

        return Response(enrich_ml_recommendations(ml_items), status=status.HTTP_200_OK)


class MLSearchView(APIView):
    """GET /ml/search?query=... — Validated ML search enriched with Django Movie metadata."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        raw_query = request.query_params.get('query')
        if raw_query is None:
            return Response(
                {'detail': "Query parameter 'query' is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        cleaned_query = str(raw_query).strip()
        if not cleaned_query:
            return Response(
                {'detail': "Query parameter 'query' must not be blank."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(cleaned_query) > 200:
            return Response(
                {'detail': "Query parameter 'query' must be 200 characters or fewer."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        limit = 30
        raw_limit = request.query_params.get('limit')
        if raw_limit is not None:
            try:
                limit = int(raw_limit)
            except (TypeError, ValueError):
                return Response(
                    {'detail': "Query parameter 'limit' must be an integer between 1 and 100."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if limit < 1 or limit > 100:
                return Response(
                    {'detail': "Query parameter 'limit' must be between 1 and 100."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            ml_items = search_movies(cleaned_query, limit=limit)
        except (
            MLServiceConfigError,
            MLServiceTimeoutError,
            MLServiceUnavailableError,
            MLServiceBadResponseError,
        ) as exc:
            return _map_ml_error_response(exc)

        return Response(enrich_ml_recommendations(ml_items), status=status.HTTP_200_OK)


class MLAiRecommendView(APIView):
    """POST /ml/ai-recommend — Prompt-based AI recommendation enriched with Django Movie metadata."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not isinstance(request.data, dict):
            return Response(
                {'detail': 'JSON object body is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_prompt = request.data.get('prompt')
        if not isinstance(raw_prompt, str):
            return Response(
                {'detail': "Field 'prompt' is required and must be a string."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        cleaned_prompt = raw_prompt.strip()
        if not cleaned_prompt:
            return Response(
                {'detail': "Field 'prompt' must not be blank."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(cleaned_prompt) > 500:
            return Response(
                {'detail': "Field 'prompt' must be 500 characters or fewer."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        top_n = 8
        if 'top_n' in request.data and request.data['top_n'] is not None:
            raw_top_n = request.data['top_n']
            if isinstance(raw_top_n, bool) or not isinstance(raw_top_n, int) or raw_top_n < 1 or raw_top_n > 50:
                return Response(
                    {'detail': "Field 'top_n' must be an integer between 1 and 50."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            top_n = raw_top_n

        # Authenticated user identity comes strictly from request.user (never client-supplied userId)
        _ = request.user.user_id

        try:
            ml_items = ai_recommend(cleaned_prompt, top_n=top_n)
        except (
            MLServiceConfigError,
            MLServiceTimeoutError,
            MLServiceUnavailableError,
            MLServiceBadResponseError,
        ) as exc:
            return _map_ml_error_response(exc)

        return Response(enrich_ml_recommendations(ml_items), status=status.HTTP_200_OK)
