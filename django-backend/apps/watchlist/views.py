from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Avg, FloatField, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.serializers import picture_address
from apps.accounts.models import UserRole
from apps.movies.models import Movie
from apps.watchlist.models import Watchlist, WatchlistStatus
from apps.watchlist.serializers import (
    WatchlistDtoSerializer,
    WatchlistEntrySerializer,
    WatchlistUpsertSerializer,
)
from apps.watchlist.sharing import can_read_watchlist, viewers_by_following, viewers_by_share, withdraw_share

User = get_user_model()


def _check_watchlist_write_access(request_user, target_user_id):
    if int(request_user.user_id) != int(target_user_id) and getattr(request_user, 'role', None) != UserRole.ADMIN:
        raise PermissionDenied('You do not have permission to modify another user\'s watchlist.')


def _check_watchlist_read_access(request_user, target_user_id):
    if int(request_user.user_id) == int(target_user_id) or getattr(request_user, 'role', None) == UserRole.ADMIN:
        return
    if can_read_watchlist(request_user.user_id, int(target_user_id)):
        return
    raise PermissionDenied('You do not have permission to view this user\'s watchlist.')


def _annotated_watchlist_queryset():
    return Watchlist.objects.select_related('movie').annotate(
        _movie_avg=Coalesce(Avg('movie__ratings__score'), Value(0.0), output_field=FloatField()),
    )


class WatchlistSaveUpdateView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        serializer = WatchlistUpsertSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        entry = serializer.save_for_user(request.user)
        entry = _annotated_watchlist_queryset().get(id=entry.id)
        return Response(WatchlistDtoSerializer(entry, context={'viewer': request.user}).data, status=status.HTTP_200_OK)

    def put(self, request):
        return self.post(request)


class WatchlistViewersView(APIView):
    """Who can see the logged-in user's own watchlist, and why."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        shared = viewers_by_share(request.user.user_id)
        followers = viewers_by_following(request.user.user_id)
        people = User.objects.filter(user_id__in=shared | followers).order_by('name', 'user_id')
        return Response(
            [
                {
                    'userId': person.user_id,
                    'name': person.name or f'User #{person.user_id}',
                    'picture': picture_address(person.picture),
                    'shared': person.user_id in shared,
                    'follows': person.user_id in followers,
                }
                for person in people
            ],
            status=status.HTTP_200_OK,
        )


class WatchlistStopSharingView(APIView):
    """Withdraws the logged-in user's own watchlist from one person."""
    permission_classes = (IsAuthenticated,)

    def delete(self, request, viewer_id):
        if not withdraw_share(request.user.user_id, int(viewer_id)):
            return Response({'detail': 'Your watchlist is not shared with this person.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {'stillHasAccess': can_read_watchlist(int(viewer_id), request.user.user_id)}, status=status.HTTP_200_OK,
        )


class WatchlistUserListView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        _check_watchlist_read_access(request.user, user_id)
        get_object_or_404(User, user_id=user_id)
        qs = _annotated_watchlist_queryset().filter(user_id=user_id).order_by('-updated_at', '-id')
        return Response(WatchlistDtoSerializer(qs, many=True, context={'viewer': request.user}).data, status=status.HTTP_200_OK)


class WatchlistUserStatusListView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id, status_name):
        _check_watchlist_read_access(request.user, user_id)
        get_object_or_404(User, user_id=user_id)

        normalized_status = (status_name or '').strip().upper()
        if normalized_status not in WatchlistStatus.values:
            raise ValidationError(
                {'status': [f"Invalid status '{normalized_status}'. Allowed: {', '.join(WatchlistStatus.values)}."]}
            )

        qs = (
            _annotated_watchlist_queryset()
            .filter(user_id=user_id, status=normalized_status)
            .order_by('-updated_at', '-id')
        )
        return Response(WatchlistDtoSerializer(qs, many=True, context={'viewer': request.user}).data, status=status.HTTP_200_OK)


class WatchlistUserMovieView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, user_id, movie_id):
        _check_watchlist_write_access(request.user, user_id)
        target_user = get_object_or_404(User, user_id=user_id)
        movie = get_object_or_404(Movie, movie_id=movie_id)

        try:
            with transaction.atomic():
                entry, _ = Watchlist.objects.get_or_create(
                    user=target_user,
                    movie=movie,
                    defaults={'status': WatchlistStatus.PLAN_TO_WATCH, 'notes': ''},
                )
        except IntegrityError as exc:
            cause = exc.__cause__
            pgcode = getattr(cause, 'pgcode', None)
            constraint = getattr(getattr(cause, 'diag', None), 'constraint_name', None)
            if pgcode in (None, '23505') and constraint == 'unique_user_movie_watchlist':
                entry = Watchlist.objects.get(user=target_user, movie=movie)
            else:
                raise

        return Response(WatchlistEntrySerializer(entry, context={'viewer': request.user}).data, status=status.HTTP_200_OK)

    def delete(self, request, user_id, movie_id):
        _check_watchlist_write_access(request.user, user_id)
        get_object_or_404(User, user_id=user_id)
        deleted_count, _ = Watchlist.objects.filter(user_id=user_id, movie_id=movie_id).delete()
        if deleted_count == 0:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)
