from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import transaction
from django.db.utils import IntegrityError
from django.test import TestCase
from rest_framework.test import APIClient

from apps.social.models import Follow

User = get_user_model()


class FollowModelTests(TestCase):
    def setUp(self):
        self.user1 = User.objects.create_user(email='s1@example.com', name='Social 1', password='pw')
        self.user2 = User.objects.create_user(email='s2@example.com', name='Social 2', password='pw')

    def test_follow_creation_and_reverse_relations(self):
        follow = Follow.objects.create(follower=self.user1, following=self.user2)
        self.assertIsNotNone(follow.id)
        self.assertEqual(self.user1.following.count(), 1)
        self.assertEqual(self.user2.followers.count(), 1)

        Follow.objects.create(follower=self.user2, following=self.user1)
        self.assertEqual(Follow.objects.count(), 2)

    def test_duplicate_follow_prevention(self):
        Follow.objects.create(follower=self.user1, following=self.user2)
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Follow.objects.create(follower=self.user1, following=self.user2)

    def test_self_follow_prevention(self):
        with transaction.atomic():
            with self.assertRaises(IntegrityError):
                Follow.objects.create(follower=self.user1, following=self.user1)

    def test_user_deletion_cascades_follows(self):
        Follow.objects.create(follower=self.user1, following=self.user2)
        Follow.objects.create(follower=self.user2, following=self.user1)
        self.user1.delete()
        self.assertEqual(Follow.objects.count(), 0)


class FollowAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user1 = User.objects.create_user(email='fa1@example.com', password='StrongPass!2026', name='FA 1')
        self.user2 = User.objects.create_user(email='fa2@example.com', password='StrongPass!2026', name='FA 2')
        self.user3 = User.objects.create_user(email='fa3@example.com', password='StrongPass!2026', name='FA 3')
        self.admin = User.objects.create_superuser(email='fa_admin@example.com', password='StrongPass!2026')

    def _auth_as(self, email):
        resp = self.client.post('/auth/login', {'email': email, 'password': 'StrongPass!2026'}, format='json')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.data['token']}")

    def test_follow_unfollow_friends_followers_and_idempotency(self):
        # Unauthenticated rejected
        self.assertEqual(self.client.post(f'/follow/{self.user1.user_id}/{self.user2.user_id}').status_code, 401)

        self._auth_as('fa1@example.com')

        # Follow user2 (and idempotent duplicate)
        f1 = self.client.post(f'/follow/{self.user1.user_id}/{self.user2.user_id}')
        self.assertEqual(f1.status_code, 200)
        self.assertEqual(f1.data['followerId'], self.user1.user_id)
        self.assertEqual(f1.data['followingId'], self.user2.user_id)

        f2 = self.client.post(f'/follow/{self.user1.user_id}/{self.user2.user_id}')
        self.assertEqual(f2.status_code, 200)
        self.assertEqual(Follow.objects.filter(follower=self.user1, following=self.user2).count(), 1)

        # Self-follow & nonexistent target
        self.assertEqual(self.client.post(f'/follow/{self.user1.user_id}/{self.user1.user_id}').status_code, 400)
        self.assertEqual(self.client.post(f'/follow/{self.user1.user_id}/999999').status_code, 404)

        # Retrieve following, friends, is-following
        following = self.client.get(f'/follow/{self.user1.user_id}')
        self.assertEqual(following.status_code, 200)
        self.assertEqual(len(following.data), 1)

        friends = self.client.get(f'/follow/friends/{self.user1.user_id}')
        self.assertEqual(friends.status_code, 200)
        self.assertEqual(len(friends.data), 1)
        self.assertEqual(friends.data[0]['userId'], self.user2.user_id)
        self.assertEqual(set(friends.data[0].keys()), {'userId', 'name', 'picture'})

        is_f = self.client.get(f'/follow/is-following/{self.user1.user_id}/{self.user2.user_id}')
        self.assertEqual(is_f.status_code, 200)
        self.assertTrue(is_f.data)

        # User2 retrieves followers
        self._auth_as('fa2@example.com')
        followers = self.client.get(f'/follow/followers/{self.user2.user_id}')
        self.assertEqual(followers.status_code, 200)
        self.assertEqual(len(followers.data), 1)
        self.assertEqual(followers.data[0]['userId'], self.user1.user_id)
        self.assertEqual(set(followers.data[0].keys()), {'userId', 'name', 'picture'})

        # User1 unfollows User2
        self._auth_as('fa1@example.com')
        unfollow = self.client.delete(f'/follow/{self.user1.user_id}/{self.user2.user_id}')
        self.assertEqual(unfollow.status_code, 204)
        self.assertEqual(self.client.delete(f'/follow/{self.user1.user_id}/{self.user2.user_id}').status_code, 404)

    def test_follow_ownership_and_private_activity_control(self):
        Follow.objects.create(follower=self.user2, following=self.user3)
        self._auth_as('fa1@example.com')

        # Spoofed followerId rejected (403), unauthorized unfollow rejected (403), private read rejected (403)
        self.assertEqual(self.client.post(f'/follow/{self.user2.user_id}/{self.user3.user_id}').status_code, 403)
        self.assertEqual(self.client.delete(f'/follow/{self.user2.user_id}/{self.user3.user_id}').status_code, 403)
        self.assertEqual(self.client.get(f'/follow/{self.user2.user_id}').status_code, 403)
        self.assertEqual(self.client.get(f'/follow/friends/{self.user2.user_id}').status_code, 403)

        # Even ADMIN cannot forge follow/unfollow on behalf of another user
        self._auth_as('fa_admin@example.com')
        self.assertEqual(self.client.post(f'/follow/{self.user1.user_id}/{self.user2.user_id}').status_code, 403)
        self.assertEqual(self.client.delete(f'/follow/{self.user2.user_id}/{self.user3.user_id}').status_code, 403)
