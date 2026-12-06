from django.urls import re_path
from apps.ratings.views import (
    RatingFriendsView,
    RatingHistoryView,
    RatingListCreateView,
    RatingUserMovieView,
)

urlpatterns = [
    re_path(r'^$', RatingListCreateView.as_view(), name='rating-list-create'),
    re_path(r'^history/(?P<user_id>\d+)/?$', RatingHistoryView.as_view(), name='rating-history'),
    re_path(r'^friends/(?P<user_id>\d+)/?$', RatingFriendsView.as_view(), name='rating-friends'),
    re_path(r'^user/(?P<user_id>\d+)/movie/(?P<movie_id>\d+)/?$', RatingUserMovieView.as_view(), name='rating-user-movie'),
]
