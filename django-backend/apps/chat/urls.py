from django.urls import re_path
from apps.chat.views import (
    ChatConversationView,
    ChatReactionView,
    ChatReadView,
    ChatRecentMessagesView,
    ChatSendMessageView,
    ChatStateView,
)

urlpatterns = [
    re_path(r'^$', ChatSendMessageView.as_view(), name='chat-send'),
    re_path(r'^state/?$', ChatStateView.as_view(), name='chat-state'),
    re_path(r'^(?P<message_id>\d{1,18})/reaction/?$', ChatReactionView.as_view(), name='chat-reaction'),
    re_path(r'^(?P<message_id>\d{1,18})/read/?$', ChatReadView.as_view(), name='chat-read'),
    re_path(r'^user/(?P<user_id>\d+)/?$', ChatRecentMessagesView.as_view(), name='chat-recent'),
    re_path(r'^(?P<user1>\d+)/(?P<user2>\d+)/?$', ChatConversationView.as_view(), name='chat-conversation'),
]
