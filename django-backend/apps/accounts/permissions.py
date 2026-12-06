from rest_framework.permissions import BasePermission, IsAuthenticated
from apps.accounts.models import UserRole

__all__ = ['IsAuthenticated', 'IsAdminRole']


class IsAdminRole(BasePermission):
    """Allow access only to active authenticated users whose current DB role is ADMIN."""

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(
            user
            and user.is_authenticated
            and getattr(user, 'is_active', False)
            and getattr(user, 'role', None) == UserRole.ADMIN
        )
