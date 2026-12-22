from datetime import timedelta

from django.db import models
from django.utils import timezone

# TMDB allows keeping its data for 6 months. After this many days the site no longer shows it.
TMDB_KEEP_DAYS = 180
TMDB_IMAGES = 'https://image.tmdb.org/t/p/w500'


class Movie(models.Model):
    movie_id = models.BigAutoField(primary_key=True)
    title = models.CharField(max_length=255)
    genre = models.CharField(max_length=255, null=True, blank=True)
    release_year = models.IntegerField()
    
    # Future ML / Extended Dataset Compatibility
    movielens_id = models.IntegerField(null=True, blank=True, unique=True)
    tmdb_id = models.IntegerField(null=True, blank=True, unique=True)
    poster_url = models.CharField(max_length=500, null=True, blank=True)
    overview = models.TextField(null=True, blank=True)

    # From TMDB (fetch_posters). Kept apart from the two fields above, which admins fill in and which win.
    tmdb_poster_path = models.CharField(max_length=100, null=True, blank=True, editable=False)
    tmdb_overview = models.TextField(null=True, blank=True, editable=False)
    tmdb_trailer_key = models.CharField(max_length=20, null=True, blank=True, editable=False)
    tmdb_fetched_at = models.DateTimeField(null=True, blank=True, editable=False)

    class Meta:
        db_table = 'movies'
        ordering = ['-release_year', 'title', 'movie_id']

    def __str__(self):
        return f"{self.title} ({self.release_year})"

    def _from_tmdb(self, value):
        is_fresh = self.tmdb_fetched_at and self.tmdb_fetched_at > timezone.now() - timedelta(days=TMDB_KEEP_DAYS)
        return value if value and is_fresh else None

    @property
    def shown_poster_url(self):
        path = self._from_tmdb(self.tmdb_poster_path)
        return self.poster_url or (f'{TMDB_IMAGES}{path}' if path else None)

    @property
    def shown_overview(self):
        return self.overview or self._from_tmdb(self.tmdb_overview)

    @property
    def shown_trailer_key(self):
        """The ID of the trailer on YouTube."""
        return self._from_tmdb(self.tmdb_trailer_key)
