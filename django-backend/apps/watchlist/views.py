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

from apps.accounts.models import UserRole
from apps.chat.models import ChatMessage
from apps.movies.models import Movie
from apps.social.models import Follow
from apps.watchlist.models import Watchlist, WatchlistStatus
from apps.watchlist.serializers import (
    WatchlistDtoSerializer,
    WatchlistEntrySerializer,
    WatchlistUpsertSerializer,
)

User = get_user_model()


def _check_watchlist_write_access(request_user, target_user_id):
    if int(request_user.user_id) != int(target_user_id) and getattr(request_user, 'role', None) != UserRole.ADMIN:
        raise PermissionDenied('You do not have permission to modify another user\'s watchlist.')


def _check_watchlist_read_access(request_user, target_user_id):
    if int(request_user.user_id) == int(target_user_id) or getattr(request_user, 'role', None) == UserRole.ADMIN:
        return
    if Follow.objects.filter(follower_id=request_user.user_id, following_id=int(target_user_id)).exists():
        return
    # Sharing a watchlist in a chat message lets that one person open it. The sender of a
    # message is always the logged-in user, so nobody can grant access to someone else's list.
    if ChatMessage.objects.filter(
        sender_id=int(target_user_id),
        receiver_id=request_user.user_id,
        shared_list_type='WATCHLIST',
    ).exists():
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
