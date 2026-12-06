from django.db import models
from django.conf import settings
from apps.movies.models import Movie

class ChatMessage(models.Model):
    id = models.BigAutoField(primary_key=True)
    
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column='sender_id',
        related_name='sent_messages',
    )
    sender_name = models.CharField(max_length=255, null=True, blank=True)
    
    receiver = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        db_column='receiver_id',
        related_name='received_messages',
    )
    receiver_name = models.CharField(max_length=255, null=True, blank=True)
    
    message = models.CharField(max_length=2000, null=True, blank=True)
    
    # Optional Attached Movie Info for sharing
    # Preserving denormalized string fields to perfectly match existing Spring Boot JSON responses
    shared_movie = models.ForeignKey(Movie, on_delete=models.SET_NULL, null=True, blank=True, db_column='shared_movie_id')
    shared_movie_title = models.CharField(max_length=255, null=True, blank=True)
    shared_movie_genre = models.CharField(max_length=255, null=True, blank=True)
    shared_movie_poster = models.CharField(max_length=500, null=True, blank=True)
    
    # Optional Shared List Type (e.g. "WATCHLIST", "FAVORITES", "TOP_PICKS")
    shared_list_type = models.CharField(max_length=255, null=True, blank=True)
    
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'chat_messages'
        ordering = ['created_at', 'id']

    def __str__(self):
        sender_label = self.sender_name or (f"User#{self.sender_id}" if self.sender_id else "Unknown")
        receiver_label = self.receiver_name or (f"User#{self.receiver_id}" if self.receiver_id else "Unknown")
        return f"Message from {sender_label} to {receiver_label} at {self.created_at}"
