"""What the profile page shows about the signed-in person. Read-only, and only their own data."""
import re
from collections import Counter

from django.db.models import Avg, Count, FloatField, Value
from django.db.models.functions import Coalesce
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.movies.models import Movie
from apps.movies.serializers import MovieSerializer
from apps.ratings.models import Rating
from apps.social.models import Follow
from apps.watchlist.models import Watchlist, WatchlistStatus

SHELF = 6
LIKED = 4  # stars
TASTE_NEEDS = 5  # ratings; fewer say little about someone's taste
TOP_GENRES = 5


def _movies(movie_ids):
    """The movies as in the catalog, in the order of the IDs."""
    movies = Movie.objects.filter(movie_id__in=movie_ids).annotate(
        average_rating=Coalesce(Avg('ratings__score'), Value(0.0), output_field=FloatField()),
        rating_count=Count('ratings'),
    )
    by_id = {data['movieId']: data for data in MovieSerializer(movies, many=True).data}
    return [by_id[movie_id] for movie_id in movie_ids if movie_id in by_id]


def _taste(ratings):
    if len(ratings) < TASTE_NEEDS:
        return None
    liked = [genre for score, genre in ratings if score >= LIKED]
    genres = Counter()
    for text in liked:
        names = {name.strip() for name in re.split(r'[|,]', text or '')}
        genres.update(name for name in names if name and not name.startswith('('))  # "(no genres listed)"
    return {
        'averageRating': round(sum(score for score, _ in ratings) / len(ratings), 1),
        'likedCount': len(liked),
        'topGenres': [
            {'name': name, 'count': count}
            for name, count in sorted(genres.items(), key=lambda item: (-item[1], item[0]))[:TOP_GENRES]
        ],
    }


class MyActivityView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        user = request.user
        mine = Rating.objects.filter(user=user)
        latest = dict(mine.order_by('-rating_id').values_list('movie_id', 'score')[:SHELF])
        favorites = list(
            Watchlist.objects.filter(user=user, status=WatchlistStatus.FAVORITE)
            .order_by('-updated_at', '-id').values_list('movie_id', flat=True)[:SHELF]
        )
        ratings = list(mine.values_list('score', 'movie__genre'))
        return Response({
            'filmsRated': len(ratings),
            'reviews': mine.exclude(review_text__isnull=True).exclude(review_text='').count(),
            'watchlist': Watchlist.objects.filter(user=user).count(),
            'followers': Follow.objects.filter(following=user).count(),
            'following': Follow.objects.filter(follower=user).count(),
            'taste': _taste(ratings),
            'tasteNeeds': TASTE_NEEDS,
            'recentlyRated': [{**movie, 'myScore': latest[movie['movieId']]} for movie in _movies(list(latest))],
            'favorites': _movies(favorites),
        })
