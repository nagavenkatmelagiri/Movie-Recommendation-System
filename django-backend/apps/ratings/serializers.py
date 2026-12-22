from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers

from apps.accounts.serializers import PublicUserSerializer, UserProfileSerializer
from apps.movies.models import Movie
from apps.movies.serializers import MovieSerializer
from apps.ratings.models import Rating

User = get_user_model()


class RatingSerializer(serializers.ModelSerializer):
    ratingId = serializers.IntegerField(source='rating_id', read_only=True)
    reviewText = serializers.CharField(
        source='review_text',
        required=False,
        allow_null=True,
        allow_blank=True,
        max_length=2000,
    )
    movie = MovieSerializer(read_only=True)
    user = UserProfileSerializer(read_only=True)

    class Meta:
        model = Rating
        fields = ('ratingId', 'score', 'reviewText', 'movie', 'user')
        read_only_fields = ('ratingId', 'movie', 'user')


class FriendRatingSerializer(RatingSerializer):
    """Ratings by other people: the author is shown without email or role."""
    user = PublicUserSerializer(read_only=True)


class RatingUpsertSerializer(serializers.Serializer):
    score = serializers.IntegerField()
    reviewText = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=2000)
    movie = serializers.DictField(required=False)
    movieId = serializers.IntegerField(required=False)

    def validate_score(self, value):
        if isinstance(self.initial_data.get('score'), bool):
            raise serializers.ValidationError('Score must be an integer between 1 and 5.')
        if value < 1 or value > 5:
            raise serializers.ValidationError('Rating score must be between 1 and 5.')
        return value

    def validate(self, attrs):
        raw_flat_id = self.initial_data.get('movieId') if isinstance(self.initial_data, dict) else None
        raw_nested = self.initial_data.get('movie') if isinstance(self.initial_data, dict) else None

        if raw_flat_id is not None:
            movie_id = raw_flat_id
        elif isinstance(raw_nested, dict):
            movie_id = raw_nested.get('movieId') if 'movieId' in raw_nested else raw_nested.get('movie_id')
        else:
            movie_id = None

        if movie_id is None:
            raise serializers.ValidationError({'movie': ['movie.movieId is required.']})

        if isinstance(movie_id, bool) or isinstance(movie_id, float):
            raise serializers.ValidationError({'movie': ['movie.movieId must be a positive integer.']})

        if isinstance(movie_id, str):
            stripped = movie_id.strip()
            if not stripped.isdigit():
                raise serializers.ValidationError({'movie': ['movie.movieId must be a positive integer.']})
            movie_id_int = int(stripped)
        elif isinstance(movie_id, int):
            movie_id_int = movie_id
        else:
            raise serializers.ValidationError({'movie': ['movie.movieId must be a positive integer.']})

        if movie_id_int <= 0:
            raise serializers.ValidationError({'movie': ['movie.movieId must be a positive integer.']})

        attrs['resolved_movie'] = get_object_or_404(Movie, movie_id=movie_id_int)
        return attrs

    def save_for_user(self, user):
        movie = self.validated_data['resolved_movie']
        score = self.validated_data['score']
        has_review = 'reviewText' in self.validated_data
        review_text = self.validated_data.get('reviewText')

        try:
            with transaction.atomic():
                rating = Rating.objects.select_for_update().filter(user=user, movie=movie).first()
                if rating is None:
                    rating = Rating.objects.create(
                        user=user,
                        movie=movie,
                        score=score,
                        review_text=review_text if has_review else None,
                    )
                else:
                    rating.score = score
                    if has_review and review_text is not None:
                        rating.review_text = review_text
                    rating.save(update_fields=['score', 'review_text'])
                return rating
        except IntegrityError as exc:
            cause = exc.__cause__
            pgcode = getattr(cause, 'pgcode', None)
            constraint = getattr(getattr(cause, 'diag', None), 'constraint_name', '') or ''
            if pgcode in (None, '23505') and 'unique_user_movie_rating' in constraint:
                with transaction.atomic():
                    rating = Rating.objects.select_for_update().get(user=user, movie=movie)
                    rating.score = score
                    if has_review and review_text is not None:
                        rating.review_text = review_text
                    rating.save(update_fields=['score', 'review_text'])
                    return rating
            raise
