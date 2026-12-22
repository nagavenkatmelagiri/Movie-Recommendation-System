from datetime import datetime, timezone
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from apps.chat.emojis import EMOJIS
from apps.chat.models import ChatMessage, ChatReadState, MessageReaction
from apps.movies.models import Movie

User = get_user_model()


class ChatMessageModelTests(TestCase):
    def setUp(self):
        self.sender = User.objects.create_user(email='c1@example.com', name='Alice', password='pw')
        self.receiver = User.objects.create_user(email='c2@example.com', name='Bob', password='pw')
        self.movie = Movie.objects.create(title='Arrival', genre='Sci-Fi', release_year=2016)

    def test_chat_message_creation_and_relationships(self):
        msg = ChatMessage.objects.create(
            sender=self.sender,
            sender_name=self.sender.name,
            receiver=self.receiver,
            receiver_name=self.receiver.name,
            message='Watch this tonight!',
            shared_movie=self.movie,
            shared_movie_title=self.movie.title,
            shared_movie_genre=self.movie.genre,
        )
        self.assertIsNotNone(msg.id)
        self.assertIsNotNone(msg.created_at)
        self.assertEqual(self.sender.sent_messages.count(), 1)
        self.assertEqual(self.receiver.received_messages.count(), 1)
        self.assertEqual(msg.shared_movie, self.movie)

    def test_chat_message_with_null_sender_and_receiver_names(self):
        nameless_sender = User.objects.create_user(email='noname1@example.com', name=None, password='pw')
        nameless_receiver = User.objects.create_user(email='noname2@example.com', name=None, password='pw')
        msg = ChatMessage.objects.create(
            sender=nameless_sender,
            sender_name=nameless_sender.name,
            receiver=nameless_receiver,
            receiver_name=nameless_receiver.name,
            message='Hello without names',
        )
        msg.full_clean()
        msg.refresh_from_db()
        self.assertIsNone(msg.sender_name)
        self.assertIsNone(msg.receiver_name)
        self.assertNotIn('None', str(msg))

    def test_chat_message_relative_shared_movie_poster(self):
        msg = ChatMessage.objects.create(
            sender=self.sender,
            sender_name=self.sender.name,
            receiver=self.receiver,
            receiver_name=self.receiver.name,
            shared_movie=self.movie,
            shared_movie_poster='/arrival_poster.jpg',
        )
        msg.full_clean()
        self.assertEqual(msg.shared_movie_poster, '/arrival_poster.jpg')

    def test_sender_deletion_preserves_chat_message_with_set_null(self):
        msg = ChatMessage.objects.create(
            sender=self.sender,
            sender_name=self.sender.name,
            receiver=self.receiver,
            receiver_name=self.receiver.name,
            message='Sender will be deleted',
        )
        self.sender.delete()
        msg.refresh_from_db()
        self.assertIsNone(msg.sender)
        self.assertEqual(msg.sender_name, 'Alice')
        self.assertEqual(msg.receiver, self.receiver)
        self.assertEqual(ChatMessage.objects.count(), 1)

    def test_receiver_deletion_preserves_chat_message_with_set_null(self):
        msg = ChatMessage.objects.create(
            sender=self.sender,
            sender_name=self.sender.name,
            receiver=self.receiver,
            receiver_name=self.receiver.name,
            message='Receiver will be deleted',
        )
        self.receiver.delete()
        msg.refresh_from_db()
        self.assertIsNone(msg.receiver)
        self.assertEqual(msg.receiver_name, 'Bob')
        self.assertEqual(msg.sender, self.sender)
        self.assertEqual(ChatMessage.objects.count(), 1)

    def test_shared_movie_set_null_on_delete(self):
        msg = ChatMessage.objects.create(
            sender=self.sender,
            sender_name=self.sender.name,
            receiver=self.receiver,
            receiver_name=self.receiver.name,
            message='Check this out',
            shared_movie=self.movie,
            shared_movie_title=self.movie.title,
        )
        self.movie.delete()
        msg.refresh_from_db()
        self.assertIsNone(msg.shared_movie)
        self.assertEqual(msg.shared_movie_title, 'Arrival')


class ChatAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user1 = User.objects.create_user(email='ca1@example.com', password='StrongPass!2026', name='Alice')
        self.user2 = User.objects.create_user(email='ca2@example.com', password='StrongPass!2026', name='Bob')
        self.user3 = User.objects.create_user(email='ca3@example.com', password='StrongPass!2026', name='Charlie')
        self.movie = Movie.objects.create(title='Arrival', genre='Sci-Fi', release_year=2016, poster_url='/arrival.jpg')

    def _auth_as(self, email):
        resp = self.client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_send_message_ignores_spoofed_sender_and_shares_movie(self):
        # Unauthenticated rejected
        self.assertEqual(self.client.post('/messages', {'receiverId': self.user2.user_id, 'message': 'Hi'}, format='json').status_code, 401)

        self._auth_as('ca1@example.com')

        # Forged senderId is ignored; sender is always request.user
        resp = self.client.post('/messages', {
            'senderId': self.user3.user_id,
            'senderName': 'Charlie',
            'receiverId': self.user2.user_id,
            'message': 'Watch Arrival!',
            'sharedMovieId': self.movie.movie_id,
        }, format='json')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data['senderId'], self.user1.user_id)
        self.assertEqual(resp.data['senderName'], 'Alice')
        self.assertEqual(resp.data['receiverId'], self.user2.user_id)
        self.assertEqual(resp.data['sharedMovieId'], self.movie.movie_id)
        self.assertEqual(resp.data['sharedMovieTitle'], 'Arrival')
        self.assertEqual(resp.data['sharedMoviePoster'], '/arrival.jpg')
        self.assertNotIn('password', str(resp.data))

        # Validation errors: nonexistent receiver, nonexistent sharedMovieId, empty message
        self.assertEqual(self.client.post('/messages', {'receiverId': 999999, 'message': 'Hi'}, format='json').status_code, 404)
        self.assertEqual(self.client.post('/messages', {'receiverId': self.user2.user_id, 'sharedMovieId': 999999}, format='json').status_code, 404)
        self.assertEqual(self.client.post('/messages', {'receiverId': self.user2.user_id, 'message': '   '}, format='json').status_code, 400)

    def test_conversation_access_control_ordering_and_deleted_refs(self):
        same_ts = datetime(2026, 1, 1, 12, 0, 0, tzinfo=timezone.utc)
        m1 = ChatMessage.objects.create(sender=self.user1, sender_name='Alice', receiver=self.user2, receiver_name='Bob', message='First')
        m2 = ChatMessage.objects.create(sender=self.user2, sender_name='Bob', receiver=self.user1, receiver_name='Alice', message='Second', shared_movie=self.movie, shared_movie_title='Arrival')
        ChatMessage.objects.filter(id__in=[m1.id, m2.id]).update(created_at=same_ts)

        # Third party (user3) cannot read user1<->user2 conversation or user1's recent messages
        self._auth_as('ca3@example.com')
        self.assertEqual(self.client.get(f'/messages/{self.user1.user_id}/{self.user2.user_id}').status_code, 403)
        self.assertEqual(self.client.get(f'/messages/user/{self.user1.user_id}').status_code, 403)

        # Participant reads conversation in deterministic (created_at, id) order
        self._auth_as('ca1@example.com')
        conv = self.client.get(f'/messages/{self.user1.user_id}/{self.user2.user_id}')
        self.assertEqual(conv.status_code, 200)
        self.assertEqual([m['id'] for m in conv.data], [m1.id, m2.id])

        # Recent messages
        recent = self.client.get(f'/messages/user/{self.user1.user_id}')
        self.assertEqual(recent.status_code, 200)
        self.assertEqual([m['id'] for m in recent.data], [m2.id, m1.id])

        # Deleted receiver & deleted movie preserve message snapshots safely in user1's message history
        self.movie.delete()
        self.user2.delete()
        recent_after = self.client.get(f'/messages/user/{self.user1.user_id}')
        self.assertEqual(recent_after.status_code, 200)
        self.assertEqual(len(recent_after.data), 2)
        by_id = {m['id']: m for m in recent_after.data}
        self.assertIsNone(by_id[m2.id]['sharedMovieId'])
        self.assertEqual(by_id[m2.id]['sharedMovieTitle'], 'Arrival')
        self.assertIsNone(by_id[m1.id]['receiverId'])
        self.assertEqual(by_id[m1.id]['receiverName'], 'Bob')

    def test_messages_after_an_id(self):
        def send(sender, receiver):
            return ChatMessage.objects.create(sender=sender, receiver=receiver, message='Hi').id

        ids = [send(self.user1, self.user2), send(self.user3, self.user1), send(self.user2, self.user1)]
        send(self.user2, self.user3)
        url = f'/messages/user/{self.user1.user_id}'
        self._auth_as('ca1@example.com')
        self.assertEqual([m['id'] for m in self.client.get(url).data], ids[::-1])
        self.assertEqual([m['id'] for m in self.client.get(f'{url}?afterId={ids[0]}').data], [ids[2], ids[1]])
        self.assertEqual(self.client.get(f'{url}?afterId={ids[2]}').data, [])
        for bad in ('-1', 'abc', '1.5', '', '9' * 30):
            self.assertEqual(self.client.get(f'{url}?afterId={bad}').status_code, 400, bad)
        self._auth_as('ca2@example.com')
        self.assertEqual(self.client.get(f'{url}?afterId=1').status_code, 403)

    def test_reactions_one_per_person_and_only_for_the_two_people(self):
        message = ChatMessage.objects.create(sender=self.user1, receiver=self.user2, message='Hi')
        url = f'/messages/{message.id}/reaction'
        self.assertEqual(self.client.put(url, {'emoji': '🔥'}, format='json').status_code, 401)
        self.assertEqual(self.client.get('/messages/state').status_code, 401)

        self.client.force_authenticate(self.user2)
        self.assertEqual(self.client.put(url, {'emoji': '🔥'}, format='json').data,
                         {'messageId': message.id, 'userId': self.user2.user_id, 'emoji': '🔥'})
        self.assertEqual(self.client.put(url, {'emoji': '❤️'}, format='json').status_code, 200)  # replaces it
        for bad in ('🇮🇳', '👍🏽', '🔥🔥', 'fire', '<b>', '', None, 5, ['🔥'], 'x' * 500):
            self.assertEqual(self.client.put(url, {'emoji': bad}, format='json').status_code, 400, bad)

        self.client.force_authenticate(self.user1)
        self.client.put(url, {'emoji': '😂'}, format='json')
        both = [(r['userId'], r['emoji']) for r in self.client.get('/messages/state').data['reactions']]
        self.assertEqual(both, [(self.user2.user_id, '❤️'), (self.user1.user_id, '😂')])

        # Nobody else can see, add or remove a reaction, or tell whether the message exists
        self.client.force_authenticate(self.user3)
        self.assertEqual(self.client.get('/messages/state').data['reactions'], [])
        for wrong in (url, '/messages/999999/reaction'):
            self.assertEqual(self.client.put(wrong, {'emoji': '🔥'}, format='json').status_code, 404)
            self.assertEqual(self.client.delete(wrong).status_code, 404)
        self.assertEqual(MessageReaction.objects.count(), 2)

        # Removing takes away only one's own
        self.client.force_authenticate(self.user1)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(MessageReaction.objects.get().user, self.user2)

    def test_any_emoji_of_the_picker_can_be_a_reaction_and_old_ones_stay_valid(self):
        message = ChatMessage.objects.create(sender=self.user1, receiver=self.user2, message='Hi')
        self.client.force_authenticate(self.user2)
        self.assertLessEqual({'❤️', '🔥', '🍿', '👏', '😂'}, EMOJIS)
        for emoji in ('👏', '🦖', '❤️‍🔥', '🕵️'):
            self.assertEqual(
                self.client.put(f'/messages/{message.id}/reaction', {'emoji': emoji}, format='json').status_code, 200, emoji)
            self.assertEqual(self.client.get('/messages/state').data['reactions'][0]['emoji'], emoji)
        field = MessageReaction._meta.get_field('emoji')
        self.assertLessEqual(max(map(len, EMOJIS)), field.max_length)

    def test_emojis_in_messages_are_stored_as_sent(self):
        self.client.force_authenticate(self.user1)
        for text in ('👍🏽', '👨‍👩‍👧‍👦 🏳️‍🌈 🇮🇳', 'Loved it ❤️‍🔥', '🍿' * 2000):
            sent = self.client.post('/messages', {'receiverId': self.user2.user_id, 'message': text}, format='json')
            self.assertEqual(sent.status_code, 200, sent.data)
            self.assertEqual(ChatMessage.objects.get(id=sent.data['id']).message, text)
        too_long = {'receiverId': self.user2.user_id, 'message': '🍿' * 2001}
        self.assertEqual(self.client.post('/messages', too_long, format='json').status_code, 400)

    def test_only_the_recipient_can_mark_messages_as_read(self):
        def send(sender, receiver):
            return ChatMessage.objects.create(sender=sender, receiver=receiver, message='Hi').id

        first, second, own = send(self.user1, self.user2), send(self.user1, self.user2), send(self.user2, self.user1)
        self.assertEqual(self.client.post(f'/messages/{first}/read').status_code, 401)
        self.client.force_authenticate(self.user2)
        self.assertEqual(self.client.get('/messages/state').data['readUpTo'], {})
        self.assertEqual(self.client.post(f'/messages/{second}/read').status_code, 204)
        # An older message from another device does not make newer ones unread again
        self.assertEqual(self.client.post(f'/messages/{first}/read').status_code, 204)
        self.assertEqual(self.client.get('/messages/state').data['readUpTo'], {str(self.user1.user_id): second})
        self.assertEqual(self.client.post(f'/messages/{own}/read').status_code, 404)
        self.assertEqual(self.client.post('/messages/999999/read').status_code, 404)

        # The sender cannot mark it, and is not told that it was read
        self.client.force_authenticate(self.user1)
        self.assertEqual(self.client.post(f'/messages/{second}/read').status_code, 404)
        self.assertEqual(self.client.get('/messages/state').data, {'reactions': [], 'readUpTo': {}, 'withdrawnShares': []})
        self.assertNotIn('read', str(self.client.get(f'/messages/user/{self.user1.user_id}').data).lower())
        self.client.force_authenticate(self.user3)
        self.assertEqual(self.client.post(f'/messages/{second}/read').status_code, 404)
        self.assertEqual(ChatReadState.objects.count(), 1)


class ReadStateMigrationTests(TransactionTestCase):
    def migrate(self, name):
        executor = MigrationExecutor(connection)
        executor.migrate([('chat', name)])
        return executor.loader.project_state([('chat', name)]).apps

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_messages_count_as_read_and_are_not_changed(self):
        users = [User.objects.create_user(email=f'm{i}@example.com', password='pw', name=f'M{i}') for i in range(3)]
        a, b, c = [u.user_id for u in users]
        apps = self.migrate('0005_message_reactions')
        old = apps.get_model('chat', 'ChatMessage')
        for sender, receiver in ((a, b), (a, b), (b, a), (None, b), (a, None), (c, c)):
            old.objects.create(sender_id=sender, receiver_id=receiver, message='Hi')
        before = list(old.objects.order_by('id').values())
        ids = [row['id'] for row in before]

        apps = self.migrate('0006_chat_read_states')
        states = apps.get_model('chat', 'ChatReadState').objects.values_list('user_id', 'contact_id', 'last_read_message_id')
        self.assertEqual(set(states), {(b, a, ids[1]), (a, b, ids[2]), (c, c, ids[5])})

        apps = self.migrate('0005_message_reactions')
        self.assertEqual(list(apps.get_model('chat', 'ChatMessage').objects.order_by('id').values()), before)
