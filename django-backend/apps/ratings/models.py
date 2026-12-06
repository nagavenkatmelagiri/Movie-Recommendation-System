from django.db import models
from django.db.models import Q
from django.conf import settings
from django.core.validators import MinValueValidator, MaxValueValidator
from apps.movies.models import Movie

class Rating(models.Model):
    rating_id = models.BigAutoField(primary_key=True)
    score = models.IntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    review_text = models.CharField(max_length=2000, null=True, blank=True)
    
    movie = models.ForeignKey(Movie, on_delete=models.CASCADE, related_name='ratings')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='ratings')

    class Meta:
        db_table = 'ratings'
        constraints = [
            models.UniqueConstraint(fields=['user', 'movie'], name='unique_user_movie_rating'),
            models.CheckConstraint(condition=Q(score__gte=1, score__lte=5), name='rating_score_range'),
        ]

    def __str__(self):
        return f"{self.user} rated {self.movie} - {self.score}/5"
