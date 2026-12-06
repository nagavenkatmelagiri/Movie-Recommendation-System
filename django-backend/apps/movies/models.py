from django.db import models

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

    class Meta:
        db_table = 'movies'
        ordering = ['-release_year', 'title', 'movie_id']

    def __str__(self):
        return f"{self.title} ({self.release_year})"
