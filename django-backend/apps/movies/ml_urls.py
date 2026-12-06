from django.urls import re_path

from apps.movies.ml_views import MLAiRecommendView, MLSearchView, MLUserRecommendationsView

urlpatterns = [
    re_path(r'^search/?$', MLSearchView.as_view(), name='ml-search'),
    re_path(r'^ai-recommend/?$', MLAiRecommendView.as_view(), name='ml-ai-recommend'),
    re_path(r'^(?P<user_id>\d+)/?$', MLUserRecommendationsView.as_view(), name='ml-user-recommendations'),
]
