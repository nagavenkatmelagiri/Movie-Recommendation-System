from django.urls import re_path
from apps.watchlist.views import (
    WatchlistSaveUpdateView,
    WatchlistUserListView,
    WatchlistUserMovieView,
    WatchlistUserStatusListView,
)

urlpatterns = [
    re_path(r'^$', WatchlistSaveUpdateView.as_view(), name='watchlist-save-update'),
    re_path(r'^(?P<user_id>\d+)/status/(?P<status_name>[^/]+)/?$', WatchlistUserStatusListView.as_view(), name='watchlist-by-status'),
    re_path(r'^(?P<user_id>\d+)/(?P<movie_id>\d+)/?$', WatchlistUserMovieView.as_view(), name='watchlist-user-movie'),
    re_path(r'^(?P<user_id>\d+)/?$', WatchlistUserListView.as_view(), name='watchlist-user-list'),
]
