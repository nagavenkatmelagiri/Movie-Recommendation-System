from django.contrib import admin
from django.urls import path, re_path, include
from django.http import JsonResponse

from apps.accounts.activity import MyActivityView
from apps.accounts.pictures import MyPictureView, photo
from apps.accounts.views import (
    LoginView,
    LogoutView,
    MeView,
    PasswordChangeView,
    RefreshView,
    RegisterView,
    SpringRegisterView,
    UserDirectoryView,
)
from apps.movies.views import AdminMovieCreateView, AdminMovieDeleteView


def health_check(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    # Phase 4: Admin Movie Management (must precede Django admin/ catch-all)
    re_path(r'^admin/movies/?$', AdminMovieCreateView.as_view(), name='admin-movie-create'),
    re_path(r'^admin/movies/(?P<movie_id>\d+)/?$', AdminMovieDeleteView.as_view(), name='admin-movie-delete'),
    re_path(r'^api/admin/movies/?$', AdminMovieCreateView.as_view(), name='api-admin-movie-create'),
    re_path(r'^api/admin/movies/(?P<movie_id>\d+)/?$', AdminMovieDeleteView.as_view(), name='api-admin-movie-delete'),

    # Phase 6: Admin Dashboard & User Management (must precede Django admin/ catch-all)
    re_path(r'^admin/(?=(?:health|stats|users)(?:/|$))', include(('apps.admin_api.urls', 'admin_api'), namespace='admin-api')),
    re_path(r'^api/admin/(?=(?:health|stats|users)(?:/|$))', include(('apps.admin_api.urls', 'admin_api'), namespace='api-admin-api')),

    path('admin/', admin.site.urls),
    re_path(r'^health/?$', health_check, name='health_root'),
    re_path(r'^api/health/?$', health_check, name='health'),

    # Spring-compatible Auth Endpoints (no trailing slash required)
    re_path(r'^auth/register/?$', SpringRegisterView.as_view(), name='spring_auth_register'),
    re_path(r'^auth/login/?$', LoginView.as_view(), name='spring_auth_login'),
    re_path(r'^auth/refresh/?$', RefreshView.as_view(), name='spring_auth_refresh'),
    re_path(r'^auth/logout/?$', LogoutView.as_view(), name='spring_auth_logout'),
    re_path(r'^auth/me/?$', MeView.as_view(), name='spring_auth_me'),
    re_path(r'^auth/me/activity/?$', MyActivityView.as_view(), name='my_activity'),
    re_path(r'^auth/me/picture/?$', MyPictureView.as_view(), name='my_picture'),
    re_path(r'^pictures/(?P<token>[\w-]{32})\.jpg$', photo, name='profile_photo'),
    re_path(r'^auth/password/?$', PasswordChangeView.as_view(), name='password_change'),

    # Existing Django /api/auth/ Routes
    re_path(r'^api/auth/register/?$', RegisterView.as_view(), name='auth_register'),
    re_path(r'^api/auth/login/?$', LoginView.as_view(), name='token_obtain_pair'),
    re_path(r'^api/auth/refresh/?$', RefreshView.as_view(), name='token_refresh'),
    re_path(r'^api/auth/logout/?$', LogoutView.as_view(), name='auth_logout'),
    re_path(r'^api/auth/me/?$', MeView.as_view(), name='auth_me'),
    re_path(r'^api/auth/me/activity/?$', MyActivityView.as_view(), name='api_my_activity'),
    re_path(r'^api/auth/me/picture/?$', MyPictureView.as_view(), name='api_my_picture'),
    re_path(r'^api/auth/password/?$', PasswordChangeView.as_view(), name='api_password_change'),

    # Phase 4: Movie APIs (Spring-compatible + /api/ aliases)
    re_path(r'^movies(?:/|$)', include(('apps.movies.urls', 'movies'), namespace='movies')),
    re_path(r'^api/movies(?:/|$)', include(('apps.movies.urls', 'movies'), namespace='api-movies')),

    # Phase 5: Ratings & Watchlist APIs (Spring-compatible + /api/ aliases)
    re_path(r'^ratings(?:/|$)', include(('apps.ratings.urls', 'ratings'), namespace='ratings')),
    re_path(r'^api/ratings(?:/|$)', include(('apps.ratings.urls', 'ratings'), namespace='api-ratings')),
    re_path(r'^watchlist(?:/|$)', include(('apps.watchlist.urls', 'watchlist'), namespace='watchlist')),
    re_path(r'^api/watchlist(?:/|$)', include(('apps.watchlist.urls', 'watchlist'), namespace='api-watchlist')),

    # Phase 6: Social (Follow) & Chat APIs (Spring-compatible + /api/ aliases)
    re_path(r'^users/?$', UserDirectoryView.as_view(), name='user-list'),
    re_path(r'^api/users/?$', UserDirectoryView.as_view(), name='api-user-list'),
    re_path(r'^follow(?:/|$)', include(('apps.social.urls', 'social'), namespace='social')),
    re_path(r'^api/follow(?:/|$)', include(('apps.social.urls', 'social'), namespace='api-social')),
    re_path(r'^messages(?:/|$)', include(('apps.chat.urls', 'chat'), namespace='chat')),
    re_path(r'^api/messages(?:/|$)', include(('apps.chat.urls', 'chat'), namespace='api-chat')),

    # Phase 7: FastAPI ML Integration Proxy APIs (Spring-compatible + /api/ aliases)
    re_path(r'^ml(?:/|$)', include(('apps.movies.ml_urls', 'ml'), namespace='ml')),
    re_path(r'^api/ml(?:/|$)', include(('apps.movies.ml_urls', 'ml'), namespace='api-ml')),
]
