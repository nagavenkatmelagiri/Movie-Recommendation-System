from django.urls import re_path
from apps.movies.views import (
    MovieAverageRatingView,
    MovieDetailView,
    MovieListCreateView,
    MovieSearchView,
    MovieTrendingView,
)

urlpatterns = [
    re_path(r'^$', MovieListCreateView.as_view(), name='movie-list-create'),
    re_path(r'^search/?$', MovieSearchView.as_view(), name='movie-search'),
    re_path(r'^trending/?$', MovieTrendingView.as_view(), name='movie-trending'),
    re_path(r'^(?P<movie_id>\d+)/average-rating/?$', MovieAverageRatingView.as_view(), name='movie-average-rating'),
    re_path(r'^(?P<movie_id>\d+)/?$', MovieDetailView.as_view(), name='movie-detail'),
]
