from django.urls import re_path
from apps.admin_api.views import (
    AdminHealthView,
    AdminStatsView,
    AdminUserDetailView,
    AdminUserListView,
    AdminUserPictureView,
    AdminUserRoleUpdateView,
)

urlpatterns = [
    re_path(r'^health/?$', AdminHealthView.as_view(), name='admin-health'),
    re_path(r'^stats/?$', AdminStatsView.as_view(), name='admin-stats'),
    re_path(r'^users/?$', AdminUserListView.as_view(), name='admin-user-list'),
    re_path(r'^users/(?P<user_id>\d+)/role/?$', AdminUserRoleUpdateView.as_view(), name='admin-user-role'),
    re_path(r'^users/(?P<user_id>\d+)/picture/?$', AdminUserPictureView.as_view(), name='admin-user-picture'),
    re_path(r'^users/(?P<user_id>\d+)/?$', AdminUserDetailView.as_view(), name='admin-user-detail'),
]
