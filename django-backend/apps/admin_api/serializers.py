from rest_framework import serializers
from apps.accounts.models import UserRole
from apps.accounts.serializers import PictureField


class AdminUserSummarySerializer(serializers.Serializer):
    userId = serializers.IntegerField(source='user_id', read_only=True)
    name = serializers.CharField(read_only=True)
    email = serializers.EmailField(read_only=True)
    role = serializers.CharField(read_only=True)
    picture = PictureField()
    ratingsCount = serializers.IntegerField(source='ratings_count', read_only=True)
    averageRatingGiven = serializers.SerializerMethodField()
    watchlistCount = serializers.IntegerField(source='watchlist_count', read_only=True)
    followingCount = serializers.IntegerField(source='following_count', read_only=True)

    def get_averageRatingGiven(self, obj):
        val = getattr(obj, 'avg_rating_given', None)
        return round(float(val), 1) if val is not None else 0.0


class AdminRoleUpdateSerializer(serializers.Serializer):
    role = serializers.CharField()

    def validate_role(self, value):
        cleaned = (value or '').strip().upper()
        if cleaned not in UserRole.values:
            raise serializers.ValidationError(
                f"Invalid role '{cleaned}'. Allowed values: {', '.join(UserRole.values)}."
            )
        return cleaned
