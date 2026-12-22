from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.chat.emojis import EMOJIS
from apps.chat.models import ChatMessage, ChatReadState, MessageReaction
from apps.chat.serializers import ChatMessageCreateSerializer, ChatMessageSerializer
from apps.watchlist.models import WatchlistShareWithdrawal

User = get_user_model()


class ChatSendMessageView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request):
        serializer = ChatMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        msg = serializer.create_for_sender(request.user)
        msg = ChatMessage.objects.select_related('sender', 'receiver', 'shared_movie').get(id=msg.id)
        return Response(ChatMessageSerializer(msg).data, status=status.HTTP_200_OK)


def _messages_of(user):
    return ChatMessage.objects.filter(Q(sender=user) | Q(receiver=user))


class ChatReactionView(APIView):
    """The user's own reaction to one message. Only the two people in the conversation can react."""
    permission_classes = (IsAuthenticated,)

    def put(self, request, message_id):
        message = get_object_or_404(_messages_of(request.user), id=int(message_id))
        emoji = request.data.get('emoji') if isinstance(request.data, dict) else None
        if not isinstance(emoji, str) or emoji not in EMOJIS:
            raise ValidationError({'emoji': ['Choose an emoji from the list.']})
        reaction, _ = MessageReaction.objects.update_or_create(
            message=message, user=request.user, defaults={'emoji': emoji},
        )
        return Response(_reaction_data(reaction), status=status.HTTP_200_OK)

    def delete(self, request, message_id):
        message = get_object_or_404(_messages_of(request.user), id=int(message_id))
        MessageReaction.objects.filter(message=message, user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _reaction_data(reaction):
    return {'messageId': reaction.message_id, 'userId': reaction.user_id, 'emoji': reaction.emoji}


class ChatReadView(APIView):
    """Marks a received message, and the earlier ones from the same sender, as read."""
    permission_classes = (IsAuthenticated,)

    def post(self, request, message_id):
        message = get_object_or_404(
            ChatMessage, id=int(message_id), receiver=request.user, sender__isnull=False,
        )
        state, created = ChatReadState.objects.get_or_create(
            user=request.user, contact_id=message.sender_id, defaults={'last_read_message_id': message.id},
        )
        if not created:
            # Another device may be further ahead; never go back
            ChatReadState.objects.filter(id=state.id, last_read_message_id__lt=message.id).update(
                last_read_message_id=message.id
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChatStateView(APIView):
    """What can change about messages that were already loaded. The chat page polls this."""
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        reactions = MessageReaction.objects.filter(
            Q(message__sender=request.user) | Q(message__receiver=request.user)
        ).order_by('id')
        withdrawals = WatchlistShareWithdrawal.objects.filter(Q(owner=request.user) | Q(viewer=request.user))
        read_states = ChatReadState.objects.filter(user=request.user)
        return Response(
            {
                'reactions': [_reaction_data(r) for r in reactions],
                'readUpTo': {str(s.contact_id): s.last_read_message_id for s in read_states},
                'withdrawnShares': [
                    {'ownerId': w.owner_id, 'viewerId': w.viewer_id, 'messageId': w.last_message_id}
                    for w in withdrawals.order_by('id')
                ],
            },
            status=status.HTTP_200_OK,
        )


class ChatConversationView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user1, user2):
        u1, u2 = int(user1), int(user2)
        if int(request.user.user_id) not in {u1, u2}:
            raise PermissionDenied('Only conversation participants may access this conversation.')

        qs = (
            ChatMessage.objects.select_related('sender', 'receiver', 'shared_movie')
            .filter(Q(sender_id=u1, receiver_id=u2) | Q(sender_id=u2, receiver_id=u1))
            .order_by('created_at', 'id')
        )
        return Response(ChatMessageSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class ChatRecentMessagesView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, user_id):
        uid = int(user_id)
        if int(request.user.user_id) != uid:
            raise PermissionDenied('You do not have permission to access another user\'s messages.')

        get_object_or_404(User, user_id=uid)
        qs = (
            ChatMessage.objects.select_related('sender', 'receiver', 'shared_movie')
            .filter(Q(sender_id=uid) | Q(receiver_id=uid))
            .order_by('-created_at', '-id')
        )
        after_id = request.query_params.get('afterId')
        if after_id is not None:
            if not after_id.isdecimal() or len(after_id) > 18:
                raise ValidationError({'afterId': ['afterId must be a non-negative integer.']})
            qs = qs.filter(id__gt=int(after_id))
        return Response(ChatMessageSerializer(qs, many=True).data, status=status.HTTP_200_OK)
