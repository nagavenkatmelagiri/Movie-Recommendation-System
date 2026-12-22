import re

from django.db.models import Avg, Count, FloatField, Q, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsAdminRole
from apps.movies.models import Movie
from apps.movies.serializers import MovieSerializer


class MoviePagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'pageSize'
    max_page_size = 100

    def get_page_size(self, request):
        raw_size = request.query_params.get('pageSize') or request.query_params.get('page_size')
        if raw_size is not None:
            try:
                parsed = int(raw_size)
            except (TypeError, ValueError):
                raise ValidationError({'pageSize': ['pageSize must be a positive integer.']})
            if parsed < 1:
                raise ValidationError({'pageSize': ['pageSize must be a positive integer.']})
            return min(parsed, self.max_page_size)
        return self.page_size


def _annotated_movies_queryset():
    return Movie.objects.annotate(
        average_rating=Coalesce(Avg('ratings__score'), Value(0.0), output_field=FloatField()),
        rating_count=Count('ratings'),
    )


def _clean_text_param(name, value):
    """Trim a text query parameter. PostgreSQL cannot store or compare NUL characters."""
    if value and '\x00' in value:
        raise ValidationError({name: ['Null characters are not allowed.']})
    return (value or '').strip()


def _title_match(query):
    """
    Case-insensitive partial title match. MovieLens stores "The Matrix" as
    "Matrix, The (1999)", so a leading article is also looked for after a comma.
    """
    match = Q(title__icontains=query)
    moved = re.fullmatch(r'(the|an|a)\s+(.+?)\s*(\(\d{0,4}\)?)?', query, flags=re.IGNORECASE)
    if moved:
        article, rest, year = moved.groups()
        match |= Q(title__icontains=rest) & Q(title__iregex=rf', {article}\s*($|[()])') & Q(title__icontains=year or '')
    return match


def _number_param(params, name, cast):
    raw = (params.get(name) or '').strip()
    if not raw:
        return None
    try:
        value = cast(raw)
        if not -10000 < value < 10000:  # also rejects nan and infinity
            raise ValueError
    except ValueError:
        raise ValidationError({name: [f'{name} must be a valid number.']})
    return value


def _apply_movie_filters(queryset, params):
    title_q = _clean_text_param('q', params.get('q') or params.get('title') or params.get('search'))
    if title_q:
        queryset = queryset.filter(_title_match(title_q))

    keyword = _clean_text_param('keyword', params.get('keyword'))
    if keyword:
        queryset = queryset.filter(_title_match(keyword) | Q(genre__icontains=keyword))

    genre_q = _clean_text_param('genre', params.get('genre'))
    if genre_q and genre_q.lower() != 'all':
        queryset = queryset.filter(genre__icontains=genre_q)

    raw_year = params.get('releaseYear') if params.get('releaseYear') is not None else params.get('release_year')
    if raw_year is not None and str(raw_year).strip() != '':
        try:
            year_val = int(str(raw_year).strip())
        except ValueError:
            raise ValidationError({'releaseYear': ['releaseYear must be a valid integer.']})
        queryset = queryset.filter(release_year=year_val)

    min_year = _number_param(params, 'minYear', int)
    if min_year is not None:
        queryset = queryset.filter(release_year__gte=min_year)

    min_rating = _number_param(params, 'minRating', float)
    if min_rating is not None:
        queryset = queryset.filter(average_rating__gte=min_rating)

    sort_param = (params.get('sort') or '').strip().upper()
    sort_map = {
        'RATING_DESC': ('-average_rating', '-rating_count', 'movie_id'),
        'RATING_ASC': ('average_rating', 'rating_count', 'movie_id'),
        'YEAR_DESC': ('-release_year', 'title', 'movie_id'),
        'YEAR_ASC': ('release_year', 'title', 'movie_id'),
        'TITLE_ASC': ('title', 'movie_id'),
        'TITLE_DESC': ('-title', 'movie_id'),
    }
    if sort_param:
        if sort_param not in sort_map:
            raise ValidationError({'sort': [f"Unsupported sort option '{sort_param}'."]})
        queryset = queryset.order_by(*sort_map[sort_param])
    else:
        queryset = queryset.order_by('-release_year', 'title', 'movie_id')

    return queryset


class MovieListCreateView(APIView):
    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsAuthenticated(), IsAdminRole()]
        return [AllowAny()]

    def get(self, request):
        queryset = _apply_movie_filters(_annotated_movies_queryset(), request.query_params)
        if 'page' in request.query_params:
            paginator = MoviePagination()
            page = paginator.paginate_queryset(queryset, request, view=self)
            serializer = MovieSerializer(page, many=True)
            return paginator.get_paginated_response(serializer.data)

        serializer = MovieSerializer(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        serializer = MovieSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        http_status = status.HTTP_201_CREATED if request.path.startswith('/api/') else status.HTTP_200_OK
        return Response(serializer.data, status=http_status)


class MovieDetailView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request, movie_id):
        movie = get_object_or_404(_annotated_movies_queryset(), movie_id=movie_id)
        serializer = MovieSerializer(movie)
        return Response(serializer.data, status=status.HTTP_200_OK)


class MovieSearchView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        # Match Spring MovieController.searchByGenre(@RequestParam String genre) -> MovieRepository.findByGenre(genre)
        genre_val = _clean_text_param('genre', request.query_params.get('genre'))
        if not genre_val:
            raise ValidationError({'genre': ["The 'genre' query parameter is required."]})

        queryset = _annotated_movies_queryset().filter(genre=genre_val).order_by('-release_year', 'title', 'movie_id')
        if 'page' in request.query_params:
            paginator = MoviePagination()
            page = paginator.paginate_queryset(queryset, request, view=self)
            serializer = MovieSerializer(page, many=True)
            return paginator.get_paginated_response(serializer.data)

        serializer = MovieSerializer(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class MovieTrendingView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        # Match Spring MovieRepository.findTrendingMovies(): inner join on ratings, ordered by AVG(score) DESC.
        queryset = (
            _annotated_movies_queryset()
            .filter(rating_count__gt=0)
            .order_by('-average_rating', '-rating_count', 'movie_id')
        )
        serializer = MovieSerializer(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class MovieAverageRatingView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request, movie_id):
        movie = get_object_or_404(_annotated_movies_queryset(), movie_id=movie_id)
        avg_val = float(movie.average_rating) if movie.rating_count > 0 else 0.0
        return Response(avg_val, status=status.HTTP_200_OK)


class AdminMovieCreateView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def post(self, request):
        serializer = MovieSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        http_status = status.HTTP_201_CREATED if request.path.startswith('/api/') else status.HTTP_200_OK
        return Response(serializer.data, status=http_status)


class AdminMovieDeleteView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def delete(self, request, movie_id):
        movie = get_object_or_404(Movie, movie_id=movie_id)
        movie.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
