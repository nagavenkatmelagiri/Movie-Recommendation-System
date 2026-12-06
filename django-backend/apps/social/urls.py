from django.urls import re_path
from apps.social.views import (
    FollowActionView,
    FollowFollowersListView,
    FollowFollowingListView,
    FollowFriendsListView,
    FollowIsFollowingView,
)

urlpatterns = [
    re_path(r'^friends/(?P<user_id>\d+)/?$', FollowFriendsListView.as_view(), name='follow-friends'),
    re_path(r'^followers/(?P<user_id>\d+)/?$', FollowFollowersListView.as_view(), name='follow-followers'),
    re_path(r'^is-following/(?P<follower_id>\d+)/(?P<following_id>\d+)/?$', FollowIsFollowingView.as_view(), name='follow-is-following'),
    re_path(r'^(?P<follower_id>\d+)/(?P<following_id>\d+)/?$', FollowActionView.as_view(), name='follow-action'),
    re_path(r'^(?P<user_id>\d+)/?$', FollowFollowingListView.as_view(), name='follow-following-list'),
]
