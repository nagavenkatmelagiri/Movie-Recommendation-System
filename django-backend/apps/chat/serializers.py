from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers

from apps.chat.models import ChatMessage
from apps.movies.models import Movie

User = get_user_model()


def _parse_positive_int(raw, field_name):
    if isinstance(raw, (bool, float)):
        raise serializers.ValidationError({field_name: [f'{field_name} must be a positive integer.']})
    if isinstance(raw, str):
        stripped = raw.strip()
        if not stripped.isdigit():
            raise serializers.ValidationError({field_name: [f'{field_name} must be a positive integer.']})
        val = int(stripped)
    elif isinstance(raw, int):
        val = raw
    else:
        raise serializers.ValidationError({field_name: [f'{field_name} must be a positive integer.']})
    if val <= 0:
        raise serializers.ValidationError({field_name: [f'{field_name} must be a positive integer.']})
    return val


class ChatMessageSerializer(serializers.ModelSerializer):
    senderId = serializers.IntegerField(source='sender_id', read_only=True)
    senderName = serializers.CharField(source='sender_name', read_only=True)
    receiverId = serializers.IntegerField(source='receiver_id', read_only=True)
    receiverName = serializers.CharField(source='receiver_name', read_only=True)
    sharedMovieId = serializers.IntegerField(source='shared_movie_id', read_only=True)
    sharedMovieTitle = serializers.CharField(source='shared_movie_title', read_only=True)
    sharedMovieGenre = serializers.CharField(source='shared_movie_genre', read_only=True)
    sharedMoviePoster = serializers.CharField(source='shared_movie_poster', read_only=True)
    sharedListType = serializers.CharField(source='shared_list_type', read_only=True)
    createdAt = serializers.DateTimeField(source='created_at', read_only=True)

    class Meta:
        model = ChatMessage
        fields = (
            'id',
            'senderId',
            'senderName',
            'receiverId',
            'receiverName',
            'message',
            'sharedMovieId',
            'sharedMovieTitle',
            'sharedMovieGenre',
            'sharedMoviePoster',
            'sharedListType',
            'createdAt',
        )
        read_only_fields = fields


class ChatMessageCreateSerializer(serializers.Serializer):
    receiverId = serializers.IntegerField()
    message = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=2000)
    sharedMovieId = serializers.IntegerField(required=False, allow_null=True)
    sharedListType = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=255)

    def validate(self, attrs):
        raw_receiver = self.initial_data.get('receiverId') if isinstance(self.initial_data, dict) else None
        if raw_receiver is None:
            raise serializers.ValidationError({'receiverId': ['receiverId is required.']})
        receiver_id = _parse_positive_int(raw_receiver, 'receiverId')
        receiver = get_object_or_404(User, user_id=receiver_id)

        raw_movie = self.initial_data.get('sharedMovieId') if isinstance(self.initial_data, dict) else None
        shared_movie = None
        if raw_movie is not None:
            movie_id = _parse_positive_int(raw_movie, 'sharedMovieId')
            shared_movie = get_object_or_404(Movie, movie_id=movie_id)

        msg_text = attrs.get('message')
        cleaned_msg = msg_text.strip() if isinstance(msg_text, str) else None
        if cleaned_msg == '':
            cleaned_msg = None

        list_type = attrs.get('sharedListType')
        cleaned_list_type = list_type.strip() if isinstance(list_type, str) else None
        if cleaned_list_type == '':
            cleaned_list_type = None

        if not cleaned_msg and shared_movie is None and not cleaned_list_type:
            raise serializers.ValidationError({'message': ['Message content, sharedMovieId, or sharedListType is required.']})

        attrs['resolved_receiver'] = receiver
        attrs['resolved_movie'] = shared_movie
        attrs['cleaned_message'] = cleaned_msg
        attrs['cleaned_list_type'] = cleaned_list_type
        return attrs

    def create_for_sender(self, sender):
        receiver = self.validated_data['resolved_receiver']
        shared_movie = self.validated_data['resolved_movie']

        with transaction.atomic():
            return ChatMessage.objects.create(
                sender=sender,
                sender_name=sender.name,
                receiver=receiver,
                receiver_name=receiver.name,
                message=self.validated_data['cleaned_message'],
                shared_movie=shared_movie,
                shared_movie_title=shared_movie.title if shared_movie else None,
                shared_movie_genre=shared_movie.genre if shared_movie else None,
                shared_movie_poster=shared_movie.poster_url if shared_movie else None,
                shared_list_type=self.validated_data['cleaned_list_type'],
            )
