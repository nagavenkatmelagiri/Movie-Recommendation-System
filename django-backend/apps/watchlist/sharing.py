"""
Who may read whose watchlist. An owner shares it by sending a chat message with
shared_list_type 'WATCHLIST', and can withdraw that per person. A later message shares it again.
"""
from django.db.models import Max

from apps.chat.models import ChatMessage
from apps.social.models import Follow
from apps.watchlist.models import WatchlistShareWithdrawal


def _latest_shares(owner_id, **viewer):
    """{viewer ID: ID of the last message in which the owner shared the watchlist}"""
    return dict(
        ChatMessage.objects.filter(
            sender_id=owner_id, receiver__isnull=False, shared_list_type='WATCHLIST', **viewer,
        )
        .order_by().values_list('receiver_id').annotate(Max('id'))
    )


def viewers_by_share(owner_id, **viewer):
    """IDs of the people the watchlist is shared with now."""
    withdrawn = dict(
        WatchlistShareWithdrawal.objects.filter(owner_id=owner_id).values_list('viewer_id', 'last_message_id')
    )
    shares = _latest_shares(owner_id, **viewer)
    return {person for person, message_id in shares.items() if person != owner_id and message_id > withdrawn.get(person, 0)}


def viewers_by_following(owner_id, **viewer):
    return set(Follow.objects.filter(following_id=owner_id, **viewer).values_list('follower_id', flat=True))


def can_read_watchlist(viewer_id, owner_id):
    return bool(
        viewers_by_following(owner_id, follower_id=viewer_id) or viewers_by_share(owner_id, receiver_id=viewer_id)
    )


def withdraw_share(owner_id, viewer_id):
    """Ends every share so far. Returns False if the watchlist was not shared with this person."""
    if viewer_id not in viewers_by_share(owner_id, receiver_id=viewer_id):
        return False
    WatchlistShareWithdrawal.objects.update_or_create(
        owner_id=owner_id, viewer_id=viewer_id,
        defaults={'last_message_id': _latest_shares(owner_id, receiver_id=viewer_id)[viewer_id]},
    )
    return True
