from django.urls import re_path
from apps.watchlist.views import (
    WatchlistSaveUpdateView,
    WatchlistStopSharingView,
    WatchlistUserListView,
    WatchlistUserMovieView,
    WatchlistUserStatusListView,
    WatchlistViewersView,
)

urlpatterns = [
    re_path(r'^$', WatchlistSaveUpdateView.as_view(), name='watchlist-save-update'),
    re_path(r'^viewers/?$', WatchlistViewersView.as_view(), name='watchlist-viewers'),
    re_path(r'^viewers/(?P<viewer_id>\d{1,18})/?$', WatchlistStopSharingView.as_view(), name='watchlist-stop-sharing'),
    re_path(r'^(?P<user_id>\d+)/status/(?P<status_name>[^/]+)/?$', WatchlistUserStatusListView.as_view(), name='watchlist-by-status'),
    re_path(r'^(?P<user_id>\d+)/(?P<movie_id>\d+)/?$', WatchlistUserMovieView.as_view(), name='watchlist-user-movie'),
    re_path(r'^(?P<user_id>\d+)/?$', WatchlistUserListView.as_view(), name='watchlist-user-list'),
]
