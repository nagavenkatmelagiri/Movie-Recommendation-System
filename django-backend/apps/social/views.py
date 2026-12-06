from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.accounts.serializers import UserProfileSerializer
from apps.social.models import Follow
from apps.social.serializers import FollowSerializer

User = get_user_model()


def _check_actor_ownership(request_user, actor_id):
    if int(request_user.user_id) != int(actor_id):
        raise PermissionDenied('You cannot perform follow actions on behalf of another user.')


def _check_read_access(request_user, target_user_id):
    if int(request_user.user_id) != int(target_user_id) and getattr(request_user, 'role', None) != UserRole.ADMIN:
        raise PermissionDenied('You do not have permission to view this user\'s follow data.')


class FollowActionView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, follower_id, following_id):
        _check_actor_ownership(request.user, follower_id)
        if int(follower_id) == int(following_id):
            raise ValidationError({'followingId': ['Users cannot follow themselves.']})

        target_user = get_object_or_404(User, user_id=int(following_id))

        try:
            with transaction.atomic():
                follow, _ = Follow.objects.get_or_create(
                    follower=request.user,
                    following=target_user,
                )
        except IntegrityError as exc:
            cause = exc.__cause__
            pgcode = getattr(cause, 'pgcode', None)
            constraint = getattr(getattr(cause, 'diag', None), 'constraint_name', None)
            if pgcode in (None, '23505') and constraint == 'unique_follow_relationship':
                follow = Follow.objects.get(follower=request.user, following=target_user)
            else:
                raise

        return Response(FollowSerializer(follow).data, status=status.HTTP_200_OK)

    def delete(self, request, follower_id, following_id):
        _check_actor_ownership(request.user, follower_id)
        deleted_count, _ = Follow.objects.filter(
            follower_id=int(follower_id),
            following_id=int(following_id),
        ).delete()
        if deleted_count == 0:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class FollowFollowingListView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        _check_read_access(request.user, user_id)
        get_object_or_404(User, user_id=int(user_id))
        qs = Follow.objects.filter(follower_id=int(user_id)).order_by('id')
        return Response(FollowSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class FollowFriendsListView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        _check_read_access(request.user, user_id)
        get_object_or_404(User, user_id=int(user_id))
        following_ids = Follow.objects.filter(follower_id=int(user_id)).values_list('following_id', flat=True)
        friends = User.objects.filter(user_id__in=following_ids).order_by('user_id')
        return Response(UserProfileSerializer(friends, many=True).data, status=status.HTTP_200_OK)


class FollowFollowersListView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        _check_read_access(request.user, user_id)
        get_object_or_404(User, user_id=int(user_id))
        follower_ids = Follow.objects.filter(following_id=int(user_id)).values_list('follower_id', flat=True)
        followers = User.objects.filter(user_id__in=follower_ids).order_by('user_id')
        return Response(UserProfileSerializer(followers, many=True).data, status=status.HTTP_200_OK)


class FollowIsFollowingView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, follower_id, following_id):
        _check_read_access(request.user, follower_id)
        exists = Follow.objects.filter(
            follower_id=int(follower_id),
            following_id=int(following_id),
        ).exists()
        return Response(exists, status=status.HTTP_200_OK)
