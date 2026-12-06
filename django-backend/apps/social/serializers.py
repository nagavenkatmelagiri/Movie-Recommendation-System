from rest_framework import serializers
from apps.social.models import Follow


class FollowSerializer(serializers.ModelSerializer):
    followerId = serializers.IntegerField(source='follower_id', read_only=True)
    followingId = serializers.IntegerField(source='following_id', read_only=True)

    class Meta:
        model = Follow
        fields = ('id', 'followerId', 'followingId')
        read_only_fields = fields
