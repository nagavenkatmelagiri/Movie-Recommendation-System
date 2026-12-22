from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, FloatField, Value
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.movies.models import Movie
from apps.movies.serializers import MovieSerializer
from apps.ratings.models import Rating
from apps.ratings.serializers import FriendRatingSerializer, RatingSerializer, RatingUpsertSerializer
from apps.social.models import Follow

User = get_user_model()


def _check_user_access(request_user, target_user_id):
    if int(request_user.user_id) != int(target_user_id) and getattr(request_user, 'role', None) != UserRole.ADMIN:
        raise PermissionDenied('You do not have permission to access another user\'s ratings.')


def _annotated_rating_queryset():
    return Rating.objects.select_related('user', 'movie').annotate(
        _movie_avg=Coalesce(Avg('movie__ratings__score'), Value(0.0), output_field=FloatField()),
        _movie_count=Count('movie__ratings'),
    )


def _attach_movie_aggregates(ratings):
    for r in ratings:
        r.movie.average_rating = getattr(r, '_movie_avg', 0.0)
        r.movie.rating_count = getattr(r, '_movie_count', 0)
    return ratings


class RatingListCreateView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if getattr(request.user, 'role', None) == UserRole.ADMIN:
            qs = _annotated_rating_queryset().order_by('-rating_id')
        else:
            qs = _annotated_rating_queryset().filter(user=request.user).order_by('-rating_id')
        ratings = _attach_movie_aggregates(list(qs))
        return Response(RatingSerializer(ratings, many=True).data, status=status.HTTP_200_OK)

    def post(self, request):
        serializer = RatingUpsertSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        rating = serializer.save_for_user(request.user)

        # Reload with aggregates for accurate movie.averageRating
        rating = _annotated_rating_queryset().get(rating_id=rating.rating_id)
        _attach_movie_aggregates([rating])
        return Response(RatingSerializer(rating).data, status=status.HTTP_200_OK)


class RatingHistoryView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        _check_user_access(request.user, user_id)
        get_object_or_404(User, user_id=user_id)

        movie_ids = list(
            Rating.objects.filter(user_id=user_id)
            .order_by('-rating_id')
            .values_list('movie_id', flat=True)
        )
        if not movie_ids:
            return Response([], status=status.HTTP_200_OK)

        movies_by_id = {
            m.movie_id: m
            for m in Movie.objects.filter(movie_id__in=movie_ids).annotate(
                average_rating=Coalesce(Avg('ratings__score'), Value(0.0), output_field=FloatField()),
                rating_count=Count('ratings'),
            )
        }
        ordered_movies = [movies_by_id[mid] for mid in dict.fromkeys(movie_ids) if mid in movies_by_id]
        return Response(MovieSerializer(ordered_movies, many=True).data, status=status.HTTP_200_OK)


class RatingFriendsView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        _check_user_access(request.user, user_id)
        get_object_or_404(User, user_id=user_id)

        friend_ids = Follow.objects.filter(follower_id=user_id).values_list('following_id', flat=True)
        qs = _annotated_rating_queryset().filter(user_id__in=friend_ids).order_by('-rating_id')
        ratings = _attach_movie_aggregates(list(qs))
        return Response(FriendRatingSerializer(ratings, many=True).data, status=status.HTTP_200_OK)


class RatingUserMovieView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id, movie_id):
        _check_user_access(request.user, user_id)
        get_object_or_404(User, user_id=user_id)
        get_object_or_404(Movie, movie_id=movie_id)

        rating = _annotated_rating_queryset().filter(user_id=user_id, movie_id=movie_id).first()
        if rating is None:
            # Match Spring RatingController.getUserMovieRating() returning null -> empty 200 response
            return HttpResponse(b'', status=status.HTTP_200_OK, content_type='application/json')

        _attach_movie_aggregates([rating])
        return Response(RatingSerializer(rating).data, status=status.HTTP_200_OK)
