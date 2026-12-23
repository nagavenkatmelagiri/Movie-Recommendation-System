import threading
import time
from io import BytesIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import ProfilePhoto
from apps.accounts.pictures import AVATARS, MAX_BYTES, MAX_SIDE, SIZE, process_photo

User = get_user_model()
URL = '/auth/me/picture'


def image_bytes(fmt='JPEG', size=(600, 400), color='red', mode='RGB', **options):
    output = BytesIO()
    Image.new(mode, size, color).save(output, fmt, **options)
    return output.getvalue()


def upload(content, name='me.jpg', kind='image/jpeg'):
    return {'photo': SimpleUploadedFile(name, content, content_type=kind)}


def as_user(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


class PictureTests(TestCase):
    def setUp(self):
        cache.clear()  # upload limits
        self.user = User.objects.create_user(email='pic@example.com', password='StrongPass!2026', name='Pic')
        self.other = User.objects.create_user(email='pic2@example.com', password='StrongPass!2026', name='Other')
        self.admin = User.objects.create_superuser(email='pica@example.com', password='StrongPass!2026', name='Boss')
        self.client = as_user(self.user)

    def put_photo(self, content, **kwargs):
        return self.client.put(URL, upload(content, **kwargs), format='multipart')

    def test_photo_is_made_small_and_square_and_loses_its_metadata(self):
        exif = Image.Exif()
        exif[0x010E] = 'SECRET-PLACE'
        exif.get_ifd(0x8825)[1] = 'N'  # GPS
        resp = self.put_photo(image_bytes(exif=exif, comment=b'SECRET-COMMENT'))
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertRegex(resp.data['picture'], r'^/pictures/[\w-]{32}\.jpg$')

        shown = APIClient().get(resp.data['picture'])  # an <img> sends no token
        self.assertEqual((shown.status_code, shown['Content-Type']), (200, 'image/jpeg'))
        self.assertEqual(shown['X-Content-Type-Options'], 'nosniff')
        self.assertIn('private', shown['Cache-Control'])
        self.assertNotIn(b'SECRET', shown.content)
        image = Image.open(BytesIO(shown.content))
        self.assertEqual((image.format, image.size, dict(image.getexif())), ('JPEG', (SIZE, SIZE), {}))

    def test_other_formats_transparency_and_turned_photos(self):
        for fmt, mode, color in (('PNG', 'RGBA', (0, 0, 0, 0)), ('WEBP', 'RGBA', (255, 0, 0, 90)), ('PNG', 'L', 9), ('JPEG', 'CMYK', 0)):
            self.assertEqual(self.put_photo(image_bytes(fmt, mode=mode, color=color)).status_code, 200, (fmt, mode))

        # Red on the left; the metadata says that it has to be turned right, so red belongs on top
        photo = Image.new('RGB', (400, 400), 'blue')
        photo.paste('red', (0, 0, 200, 400))
        exif, output = Image.Exif(), BytesIO()
        exif[0x0112] = 6
        photo.save(output, 'JPEG', exif=exif)
        address = self.put_photo(output.getvalue()).data['picture']
        turned = Image.open(BytesIO(self.client.get(address).content))
        self.assertGreater(turned.getpixel((SIZE // 2, 10))[0], 200)
        self.assertGreater(turned.getpixel((SIZE // 2, SIZE - 10))[2], 200)

    def test_files_that_are_not_photos_are_refused(self):
        self.put_photo(image_bytes())
        before = self.client.get('/auth/me').data['picture']
        good = image_bytes()
        cases = {
            'svg': b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
            'text named .jpg': b'hello',
            'gif named .jpg': image_bytes('GIF'),
            'bmp': image_bytes('BMP'),
            'cut off': good[:len(good) // 2],
            'too wide': image_bytes('PNG', size=(MAX_SIDE + 1, 1)),
            'too big': good + b'\0' * MAX_BYTES,
        }
        for label, content in cases.items():
            cache.clear()
            resp = self.put_photo(content)
            self.assertEqual(resp.status_code, 400, label)
            self.assertIn('photo', resp.data, label)
        self.assertEqual(self.client.get('/auth/me').data['picture'], before)
        # The name and the stated type don't matter, only the content
        cache.clear()
        self.assertEqual(self.put_photo(image_bytes('PNG'), name='x.exe', kind='text/html').status_code, 200)

    def test_photos_are_unpacked_one_at_a_time(self):
        running, most = [], []

        def slow(file):
            running.append(file)
            most.append(len(running))
            time.sleep(0.02)
            running.remove(file)

        with patch('apps.accounts.pictures._process_photo', slow):
            threads = [threading.Thread(target=process_photo, args=(n,)) for n in range(5)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join()
        self.assertEqual(most, [1] * 5)

    def test_avatar_new_photo_and_removal(self):
        for bad in ('nope', '', None, 5, ['popcorn'], 'photo:abc'):
            cache.clear()
            self.assertEqual(self.client.put(URL, {'avatar': bad}, format='json').status_code, 400, bad)
        cache.clear()
        self.assertEqual(self.client.put(URL, ['popcorn'], format='json').status_code, 400)
        first = self.put_photo(image_bytes()).data['picture']
        second = self.put_photo(image_bytes(color='blue')).data['picture']
        self.assertNotEqual(first, second)
        self.assertEqual(self.client.get(first).status_code, 404)
        self.assertEqual(self.client.put(URL, {'avatar': 'popcorn'}, format='json').data['picture'], 'avatar:popcorn')
        self.assertEqual(self.client.get(second).status_code, 404)
        self.assertEqual(ProfilePhoto.objects.count(), 0)
        self.assertIsNone(self.client.delete(URL).data['picture'])
        self.assertIsNone(self.client.delete(URL).data['picture'])

    def test_who_sees_and_changes_pictures(self):
        for call in (APIClient().put(URL, {'avatar': 'popcorn'}, format='json'), APIClient().delete(URL)):
            self.assertEqual(call.status_code, 401)
        address = self.put_photo(image_bytes()).data['picture']
        others = {u['userId']: u for u in as_user(self.other).get('/users').data}
        self.assertEqual(others[self.user.user_id], {'userId': self.user.user_id, 'name': 'Pic', 'picture': address})
        self.assertEqual(APIClient().get('/users').status_code, 401)
        self.assertEqual(APIClient().get('/pictures/' + 'x' * 32 + '.jpg').status_code, 404)
        self.assertEqual(APIClient().post(address).status_code, 405)
        # The profile form can't set a picture directly
        self.client.patch('/auth/me', {'name': 'Pic', 'picture': 'photo:evil'}, format='json')
        self.assertEqual(self.client.get('/auth/me').data['picture'], address)

    def test_only_admins_can_remove_the_picture_of_someone_else(self):
        self.client.put(URL, {'avatar': 'robot'}, format='json')
        url = f'/admin/users/{self.user.user_id}/picture'
        self.assertEqual(as_user(self.other).delete(url).status_code, 403)
        admin = as_user(self.admin)
        self.assertEqual(admin.put(url, {'avatar': 'ghost'}, format='json').status_code, 405)
        row = next(u for u in admin.get('/admin/users').data if u['userId'] == self.user.user_id)
        self.assertEqual(row['picture'], 'avatar:robot')
        self.assertIsNone(admin.delete(url).data['picture'])
        self.assertIsNone(User.objects.get(pk=self.user.pk).picture)
        self.assertEqual(admin.delete('/admin/users/999999/picture').status_code, 404)

    def test_lists_never_load_image_data_and_uploads_are_limited(self):
        self.put_photo(image_bytes())
        with CaptureQueriesContext(connection) as queries:
            as_user(self.other).get('/users')
        self.assertFalse([q for q in queries if 'profile_photos' in q['sql']])
        codes = [self.client.put(URL, {'avatar': AVATARS[0]}, format='json').status_code for _ in range(11)]
        self.assertEqual(codes[-1], 429)
        self.assertEqual(self.client.delete(URL).status_code, 200)  # removing always works

    def test_deleting_the_account_deletes_the_photo(self):
        self.put_photo(image_bytes())
        self.user.delete()
        self.assertEqual(ProfilePhoto.objects.count(), 0)
