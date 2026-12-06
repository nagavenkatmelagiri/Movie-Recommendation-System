from django.urls import re_path
from apps.chat.views import (
    ChatConversationView,
    ChatRecentMessagesView,
    ChatSendMessageView,
)

urlpatterns = [
    re_path(r'^$', ChatSendMessageView.as_view(), name='chat-send'),
    re_path(r'^user/(?P<user_id>\d+)/?$', ChatRecentMessagesView.as_view(), name='chat-recent'),
    re_path(r'^(?P<user1>\d+)/(?P<user2>\d+)/?$', ChatConversationView.as_view(), name='chat-conversation'),
]
