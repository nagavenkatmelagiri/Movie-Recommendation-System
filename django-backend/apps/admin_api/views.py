import re

import django
from django.contrib.auth import get_user_model
from django.db import DatabaseError, connection, transaction
from django.db.models import Avg, Count, FloatField, IntegerField, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.accounts.permissions import IsAdminRole
from apps.accounts.pictures import remove_picture
from apps.accounts.serializers import UserProfileSerializer
from apps.admin_api.serializers import AdminRoleUpdateSerializer, AdminUserSummarySerializer
from apps.chat.models import ChatMessage
from apps.movies.ml_client import check_ml_service_health
from apps.movies.models import Movie
from apps.ratings.models import Rating
from apps.ratings.serializers import RatingSerializer
from apps.social.models import Follow
from apps.watchlist.models import Watchlist
from apps.watchlist.serializers import WatchlistDtoSerializer

User = get_user_model()


def _lock_admins_and_target_user(actor_id, target_uid):
    """
    Lock all active ADMIN rows in deterministic user_id ascending order, then
    lock the actor and target user rows in deterministic user_id ascending order.
    Revalidates the requesting administrator's current DB state (exists,
    is_active=True, role == ADMIN) inside transaction.atomic() to prevent
    stale-role authorization races.
    """
    active_admins = list(
        User.objects.select_for_update()
        .filter(role=UserRole.ADMIN, is_active=True)
        .order_by('user_id')
    )
    lock_ids = sorted({int(actor_id), int(target_uid)})
    locked_users = {
        u.user_id: u
        for u in User.objects.select_for_update().filter(user_id__in=lock_ids).order_by('user_id')
    }
    actor = locked_users.get(int(actor_id))
    if actor is None or not actor.is_active or actor.role != UserRole.ADMIN:
        raise PermissionDenied('Administrator privileges have been revoked.')
    target_user = locked_users.get(int(target_uid))
    if target_user is None:
        raise Http404('No User matches the given query.')
    return active_admins, target_user


class AdminStatsView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def get(self, request):
        rating_agg = Rating.objects.aggregate(avg=Coalesce(Avg('score'), Value(0.0), output_field=FloatField()))
        avg_val = round(float(rating_agg['avg']), 1) if rating_agg['avg'] else 0.0

        genre_distribution = {}
        for raw_genre in Movie.objects.exclude(genre__isnull=True).values_list('genre', flat=True):
            for part in re.split(r'[|,]+', raw_genre):
                clean = part.strip()
                if clean:
                    genre_distribution[clean] = genre_distribution.get(clean, 0) + 1

        return Response({
            'totalUsers': User.objects.count(),
            'totalMovies': Movie.objects.count(),
            'totalRatings': Rating.objects.count(),
            'totalWatchlistEntries': Watchlist.objects.count(),
            'totalMessages': ChatMessage.objects.count(),
            'systemAverageRating': avg_val,
            'genreDistribution': genre_distribution,
        }, status=status.HTTP_200_OK)


def _check_database():
    try:
        with connection.cursor() as cursor:
            cursor.execute('SHOW server_version')
            version = cursor.fetchone()[0]
    except DatabaseError:
        return {'status': 'unreachable', 'engine': connection.display_name, 'version': None}
    return {'status': 'ok', 'engine': connection.display_name, 'version': version}


class AdminHealthView(APIView):
    """Checks each service when asked. Nothing here is assumed or hardcoded."""
    permission_classes = (IsAuthenticated, IsAdminRole)

    def get(self, request):
        return Response({
            'checkedAt': timezone.now(),
            'api': {'status': 'ok', 'version': django.get_version()},
            'database': _check_database(),
            'mlService': {'status': check_ml_service_health()},
        }, status=status.HTTP_200_OK)


class AdminUserListView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def get(self, request):
        ratings_count_sq = (
            Rating.objects.filter(user_id=OuterRef('pk'))
            .values('user_id')
            .annotate(c=Count('rating_id'))
            .values('c')[:1]
        )
        ratings_avg_sq = (
            Rating.objects.filter(user_id=OuterRef('pk'))
            .values('user_id')
            .annotate(a=Avg('score'))
            .values('a')[:1]
        )
        watchlist_count_sq = (
            Watchlist.objects.filter(user_id=OuterRef('pk'))
            .values('user_id')
            .annotate(c=Count('id'))
            .values('c')[:1]
        )
        following_count_sq = (
            Follow.objects.filter(follower_id=OuterRef('pk'))
            .values('follower_id')
            .annotate(c=Count('id'))
            .values('c')[:1]
        )

        users = User.objects.annotate(
            ratings_count=Coalesce(Subquery(ratings_count_sq, output_field=IntegerField()), Value(0)),
            avg_rating_given=Coalesce(Subquery(ratings_avg_sq, output_field=FloatField()), Value(0.0)),
            watchlist_count=Coalesce(Subquery(watchlist_count_sq, output_field=IntegerField()), Value(0)),
            following_count=Coalesce(Subquery(following_count_sq, output_field=IntegerField()), Value(0)),
        ).order_by('user_id')

        return Response(AdminUserSummarySerializer(users, many=True).data, status=status.HTTP_200_OK)


class AdminUserDetailView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def get(self, request, user_id):
        uid = int(user_id)
        target_user = get_object_or_404(User, user_id=uid)

        ratings_qs = list(
            Rating.objects.filter(user_id=uid)
            .select_related('user', 'movie')
            .annotate(
                _movie_avg=Coalesce(Avg('movie__ratings__score'), Value(0.0), output_field=FloatField()),
                _movie_count=Count('movie__ratings'),
            )
            .order_by('-rating_id')
        )
        for r in ratings_qs:
            r.movie.average_rating = getattr(r, '_movie_avg', 0.0)
            r.movie.rating_count = getattr(r, '_movie_count', 0)

        total_ratings = len(ratings_qs)
        avg_rating = round(sum(r.score for r in ratings_qs) / total_ratings, 1) if total_ratings > 0 else 0.0

        watchlist_qs = (
            Watchlist.objects.filter(user_id=uid)
            .select_related('movie')
            .annotate(_movie_avg=Coalesce(Avg('movie__ratings__score'), Value(0.0), output_field=FloatField()))
            .order_by('-updated_at', '-id')
        )

        friend_ids = Follow.objects.filter(follower_id=uid).values_list('following_id', flat=True)
        friends_qs = User.objects.filter(user_id__in=friend_ids).order_by('user_id')

        # Counts only: admins must not see message content or who a user talks to.
        message_counts = ChatMessage.objects.aggregate(
            sent=Count('id', filter=Q(sender_id=uid)),
            received=Count('id', filter=Q(receiver_id=uid)),
        )

        return Response({
            'user': UserProfileSerializer(target_user).data,
            'ratings': RatingSerializer(ratings_qs, many=True).data,
            'watchlist': WatchlistDtoSerializer(watchlist_qs, many=True).data,
            'followedFriends': UserProfileSerializer(friends_qs, many=True).data,
            'messagesSent': message_counts['sent'],
            'messagesReceived': message_counts['received'],
            'totalRatings': total_ratings,
            'averageRating': avg_rating,
        }, status=status.HTTP_200_OK)

    def delete(self, request, user_id):
        uid = int(user_id)
        with transaction.atomic():
            active_admins, target_user = _lock_admins_and_target_user(request.user.user_id, uid)
            if target_user.role == UserRole.ADMIN and target_user.is_active and len(active_admins) <= 1:
                raise ValidationError({'detail': 'Cannot delete the last active administrator.'})
            target_user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminUserPictureView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def delete(self, request, user_id):
        return Response(UserProfileSerializer(remove_picture(int(user_id))).data, status=status.HTTP_200_OK)


class AdminUserRoleUpdateView(APIView):
    permission_classes = (IsAuthenticated, IsAdminRole)

    def put(self, request, user_id):
        uid = int(user_id)
        serializer = AdminRoleUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_role = serializer.validated_data['role']

        with transaction.atomic():
            active_admins, target_user = _lock_admins_and_target_user(request.user.user_id, uid)
            if (
                target_user.role == UserRole.ADMIN
                and new_role != UserRole.ADMIN
                and target_user.is_active
                and len(active_admins) <= 1
            ):
                raise ValidationError({'role': ['Cannot demote the last active administrator.']})
            target_user.role = new_role
            target_user.save(update_fields=['role'])

        return Response(UserProfileSerializer(target_user).data, status=status.HTTP_200_OK)
