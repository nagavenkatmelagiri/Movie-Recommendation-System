from django.db import IntegrityError, transaction
from rest_framework import serializers
from apps.movies.models import Movie


class MovieSerializer(serializers.ModelSerializer):
    movieId = serializers.IntegerField(source='movie_id', read_only=True)
    releaseYear = serializers.IntegerField(source='release_year')
    posterUrl = serializers.CharField(
        source='poster_url',
        required=False,
        allow_null=True,
        allow_blank=True,
        max_length=500,
    )
    movielensId = serializers.IntegerField(
        source='movielens_id',
        required=False,
        allow_null=True,
        min_value=1,
        max_value=2147483647,
    )
    tmdbId = serializers.IntegerField(source='tmdb_id', required=False, allow_null=True)
    trailerKey = serializers.CharField(source='shown_trailer_key', read_only=True)
    averageRating = serializers.SerializerMethodField()
    ratingCount = serializers.SerializerMethodField()

    class Meta:
        model = Movie
        fields = (
            'movieId',
            'title',
            'genre',
            'releaseYear',
            'posterUrl',
            'overview',
            'movielensId',
            'tmdbId',
            'trailerKey',
            'averageRating',
            'ratingCount',
        )
        read_only_fields = ('movieId', 'averageRating', 'ratingCount')

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['posterUrl'] = instance.shown_poster_url
        data['overview'] = instance.shown_overview
        return data

    def get_averageRating(self, obj):
        val = getattr(obj, 'average_rating', None)
        if val is None:
            return 0.0
        return float(val)

    def get_ratingCount(self, obj):
        val = getattr(obj, 'rating_count', None)
        return int(val) if val is not None else 0

    def validate_title(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError('Movie title is required.')
        return cleaned

    def validate_genre(self, value):
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None

    def validate_releaseYear(self, value):
        if value < 1888 or value > 2100:
            raise serializers.ValidationError('Release year must be between 1888 and 2100.')
        return value

    def validate_movielensId(self, value):
        if value is not None and Movie.objects.filter(movielens_id=value).exists():
            raise serializers.ValidationError('A movie with this movielensId already exists.')
        return value

    def validate_tmdbId(self, value):
        if value is not None and Movie.objects.filter(tmdb_id=value).exists():
            raise serializers.ValidationError('A movie with this tmdbId already exists.')
        return value

    def create(self, validated_data):
        try:
            with transaction.atomic():
                return super().create(validated_data)
        except IntegrityError as exc:
            cause = exc.__cause__
            pgcode = getattr(cause, 'pgcode', None)
            constraint = getattr(getattr(cause, 'diag', None), 'constraint_name', '') or ''
            if pgcode in (None, '23505'):
                if 'movielens_id' in constraint:
                    raise serializers.ValidationError({'movielensId': ['A movie with this movielensId already exists.']})
                if 'tmdb_id' in constraint:
                    raise serializers.ValidationError({'tmdbId': ['A movie with this tmdbId already exists.']})
            raise
