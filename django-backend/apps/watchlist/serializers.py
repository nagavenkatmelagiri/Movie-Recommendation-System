from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers

from apps.movies.models import Movie
from apps.watchlist.models import Watchlist, WatchlistStatus


class PrivateNotesMixin:
    """
    Watchlist notes are private to their owner. They are dropped unless the view
    passes the owner as context['viewer'], so a forgotten context never leaks them.
    """

    def to_representation(self, instance):
        data = super().to_representation(instance)
        viewer = self.context.get('viewer')
        if viewer is None or viewer.user_id != instance.user_id:
            data.pop('notes', None)
        return data


class WatchlistEntrySerializer(PrivateNotesMixin, serializers.ModelSerializer):
    userId = serializers.IntegerField(source='user_id', read_only=True)
    movieId = serializers.IntegerField(source='movie_id', read_only=True)
    userRating = serializers.IntegerField(source='user_rating', read_only=True)
    addedAt = serializers.DateTimeField(source='added_at', read_only=True)
    updatedAt = serializers.DateTimeField(source='updated_at', read_only=True)

    class Meta:
        model = Watchlist
        fields = ('id', 'userId', 'movieId', 'status', 'notes', 'userRating', 'addedAt', 'updatedAt')
        read_only_fields = fields


class WatchlistDtoSerializer(PrivateNotesMixin, serializers.ModelSerializer):
    userId = serializers.IntegerField(source='user_id', read_only=True)
    movieId = serializers.IntegerField(source='movie_id', read_only=True)
    title = serializers.SerializerMethodField()
    genre = serializers.SerializerMethodField()
    releaseYear = serializers.SerializerMethodField()
    averageRating = serializers.SerializerMethodField()
    posterUrl = serializers.CharField(source='movie.shown_poster_url', read_only=True)
    overview = serializers.CharField(source='movie.shown_overview', read_only=True)
    trailerKey = serializers.CharField(source='movie.shown_trailer_key', read_only=True)
    status = serializers.SerializerMethodField()
    notes = serializers.SerializerMethodField()
    userRating = serializers.SerializerMethodField()
    addedAt = serializers.DateTimeField(source='added_at', read_only=True)
    updatedAt = serializers.DateTimeField(source='updated_at', read_only=True)

    class Meta:
        model = Watchlist
        fields = (
            'id',
            'userId',
            'movieId',
            'title',
            'genre',
            'releaseYear',
            'averageRating',
            'posterUrl',
            'overview',
            'trailerKey',
            'status',
            'notes',
            'userRating',
            'addedAt',
            'updatedAt',
        )
        read_only_fields = fields

    def get_title(self, obj):
        return obj.movie.title

    def get_genre(self, obj):
        return obj.movie.genre

    def get_releaseYear(self, obj):
        return obj.movie.release_year

    def get_averageRating(self, obj):
        # 0.0 means "not rated", as in the movie catalog.
        return round(float(getattr(obj, '_movie_avg', None) or 0.0), 1)

    def get_status(self, obj):
        return obj.status or WatchlistStatus.PLAN_TO_WATCH

    def get_notes(self, obj):
        return obj.notes if obj.notes is not None else ""

    def get_userRating(self, obj):
        return obj.user_rating if obj.user_rating is not None else 0


class WatchlistUpsertSerializer(serializers.Serializer):
    movieId = serializers.IntegerField()
    status = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    notes = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    userRating = serializers.IntegerField(required=False, allow_null=True)

    def validate_status(self, value):
        if value is None:
            return None
        cleaned = value.strip().upper()
        if not cleaned:
            return None
        if cleaned not in WatchlistStatus.values:
            raise serializers.ValidationError(
                f"Invalid status '{cleaned}'. Allowed values: {', '.join(WatchlistStatus.values)}."
            )
        return cleaned

    def validate_userRating(self, value):
        raw = self.initial_data.get('userRating') if isinstance(self.initial_data, dict) else None
        if isinstance(raw, bool) or isinstance(raw, float):
            raise serializers.ValidationError('userRating must be an integer between 1 and 5 (or 0 when unrated).')
        if value is None or value == 0:
            return None
        if value < 0 or value > 5:
            raise serializers.ValidationError('userRating must be between 1 and 5 (or 0 when unrated).')
        return value

    def validate_movieId(self, value):
        return get_object_or_404(Movie, movie_id=value)

    def save_for_user(self, user):
        movie = self.validated_data['movieId']
        incoming_status = self.validated_data.get('status')
        has_notes = 'notes' in self.validated_data
        notes = (self.validated_data.get('notes') or '').strip() if has_notes and self.validated_data.get('notes') is not None else None
        user_rating = self.validated_data.get('userRating')

        def _apply_fields(entry, is_new):
            if incoming_status is not None:
                entry.status = incoming_status
            elif is_new or not entry.status:
                entry.status = WatchlistStatus.PLAN_TO_WATCH
            if has_notes and notes is not None:
                entry.notes = notes
            if user_rating is not None:
                entry.user_rating = user_rating
            entry.save()
            return entry

        try:
            with transaction.atomic():
                entry = Watchlist.objects.select_for_update().filter(user=user, movie=movie).first()
                if entry is None:
                    entry = Watchlist(user=user, movie=movie)
                    return _apply_fields(entry, is_new=True)
                return _apply_fields(entry, is_new=False)
        except IntegrityError as exc:
            cause = exc.__cause__
            pgcode = getattr(cause, 'pgcode', None)
            constraint = getattr(getattr(cause, 'diag', None), 'constraint_name', '') or ''
            if pgcode in (None, '23505') and 'unique_user_movie_watchlist' in constraint:
                with transaction.atomic():
                    entry = Watchlist.objects.select_for_update().get(user=user, movie=movie)
                    return _apply_fields(entry, is_new=False)
            raise
