from django.contrib import admin
from django.urls import path, include
from django.http import JsonResponse
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from apps.accounts.views import RegisterView

def health_check(request):
    return JsonResponse({"status": "ok"})

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', health_check, name='health'),
    
    # Auth JWT Endpoints
    path('api/auth/login/', TokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/auth/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('api/auth/register/', RegisterView.as_view(), name='auth_register'),

    # Placeholders for phase 2
    # path('api/movies/', include('apps.movies.urls')),
    # path('api/ratings/', include('apps.ratings.urls')),
    # path('api/watchlist/', include('apps.watchlist.urls')),
    # path('api/social/', include('apps.social.urls')),
    # path('api/chat/', include('apps.chat.urls')),
    # path('api/admin/', include('apps.admin_api.urls')),
]