from django.db import models
from django.db.models import Q
from django.conf import settings
from apps.movies.models import Movie

class WatchlistStatus(models.TextChoices):
    PLAN_TO_WATCH = 'PLAN_TO_WATCH', 'Plan to Watch'
    WATCHING = 'WATCHING', 'Watching'
    COMPLETED = 'COMPLETED', 'Completed'
    FAVORITE = 'FAVORITE', 'Favorite'

class Watchlist(models.Model):
    id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, db_column='user_id', related_name='watchlists')
    movie = models.ForeignKey(Movie, on_delete=models.CASCADE, db_column='movie_id', related_name='watchlisted_by')
    
    status = models.CharField(
        max_length=50,
        choices=WatchlistStatus.choices,
        default=WatchlistStatus.PLAN_TO_WATCH
    )
    notes = models.TextField(null=True, blank=True)
    user_rating = models.IntegerField(null=True, blank=True)
    
    added_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'watchlist'
        constraints = [
            models.UniqueConstraint(fields=['user', 'movie'], name='unique_user_movie_watchlist'),
            models.CheckConstraint(
                condition=Q(status__in=WatchlistStatus.values),
                name='watchlist_valid_status',
            ),
        ]

    def __str__(self):
        return f"{self.user} - {self.movie} ({self.status})"

class WatchlistShareWithdrawal(models.Model):
    """The owner stopped sharing with one person: shares up to this message no longer count."""

    id = models.BigAutoField(primary_key=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='withdrawn_shares')
    viewer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    last_message_id = models.BigIntegerField()

    class Meta:
        db_table = 'watchlist_share_withdrawals'
        constraints = [
            models.UniqueConstraint(fields=['owner', 'viewer'], name='unique_withdrawal_per_viewer'),
        ]

    def __str__(self):
        return f'User {self.owner_id} stopped sharing with user {self.viewer_id}'
