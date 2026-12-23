"""
Profile pictures: a ready-made drawing or the person's own photo.

A photo is stored in the database, because free hosting keeps no files. Its address holds a random
token, which only signed-in members get, together with the name. A new photo gets a new address.
"""
import secrets
import threading
from io import BytesIO

from django.contrib.auth import get_user_model
from django.db import transaction
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_safe
from PIL import Image, ImageOps
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import ProfilePhoto
from apps.accounts.serializers import UserProfileSerializer

User = get_user_model()

# The drawings are in react-frontend/src/components/Common/avatars.jsx
AVATARS = (
    'popcorn', 'camera', 'clapper', 'reel', 'ticket', 'glasses',
    'megaphone', 'chair', 'ghost', 'robot', 'rocket', 'moon',
)
SIZE = 320  # pixels
MAX_BYTES = 2 * 1024 * 1024
MAX_SIDE = 2048  # the website sends 640
FORMATS = ('JPEG', 'PNG', 'WEBP')
BEHIND_TRANSPARENT = '#282623'

# A small file can unpack to a large image. One at a time fits in the memory of a free server.
_one_at_a_time = threading.Lock()


def process_photo(file):
    with _one_at_a_time:
        return _process_photo(file)


def _process_photo(file):
    """
    A square JPEG without metadata, such as the place where the photo was taken. The type is read
    from the content, never from the name.
    """
    if file.size > MAX_BYTES:
        raise ValidationError({'photo': ['The photo is too big. The limit is 2 MB.']})
    try:
        with Image.open(file, formats=FORMATS) as image:
            if max(image.size) > MAX_SIDE:  # before the pixels are unpacked
                raise ValidationError({'photo': [f'The photo may be at most {MAX_SIDE} pixels wide and high.']})
            turned = ImageOps.exif_transpose(image).convert('RGBA')
    except ValidationError:
        raise
    except Exception:  # damaged files fail in many ways
        raise ValidationError({'photo': ['This is not a photo we can read. Use a JPEG, PNG or WebP file.']}) from None
    square = ImageOps.fit(turned, (SIZE, SIZE), Image.Resampling.LANCZOS)
    flat = Image.new('RGB', square.size, BEHIND_TRANSPARENT)
    flat.paste(square, mask=square.getchannel('A'))
    output = BytesIO()
    flat.save(output, 'JPEG', quality=85, optimize=True)
    return output.getvalue()


def _set_picture(user, picture, photo=None):
    with transaction.atomic():
        User.objects.select_for_update().get(pk=user.pk)  # one change at a time
        ProfilePhoto.objects.filter(user=user).delete()
        if photo:
            token = secrets.token_urlsafe(24)
            ProfilePhoto.objects.create(user=user, token=token, image=photo)
            picture = f'photo:{token}'
        user.picture = picture
        user.save(update_fields=['picture'])


class MyPictureView(APIView):
    permission_classes = (IsAuthenticated,)
    throttle_scope = 'profile_picture'

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == 'PUT' else []

    def put(self, request):
        """Either a file in `photo`, or the name of a drawing in `avatar`."""
        length = request.META.get('CONTENT_LENGTH') or '0'
        if not length.isdigit() or int(length) > MAX_BYTES + 10_000:  # before reading it
            raise ValidationError({'photo': ['The photo is too big. The limit is 2 MB.']})
        photo = request.FILES.get('photo')
        if photo:
            _set_picture(request.user, None, process_photo(photo))
        else:
            avatar = request.data.get('avatar') if hasattr(request.data, 'get') else None
            if avatar not in AVATARS:
                raise ValidationError({'avatar': ['Choose a photo or one of the pictures.']})
            _set_picture(request.user, f'avatar:{avatar}')
        return Response(UserProfileSerializer(request.user).data, status=status.HTTP_200_OK)

    def delete(self, request):
        _set_picture(request.user, None)
        return Response(UserProfileSerializer(request.user).data, status=status.HTTP_200_OK)


def remove_picture(user_id):
    """For admins, who can remove a picture but not choose one."""
    user = get_object_or_404(User, user_id=user_id)
    _set_picture(user, None)
    return user


@require_safe
def photo(request, token):
    image = ProfilePhoto.objects.filter(token=token).values_list('image', flat=True).first()
    if image is None:
        raise Http404
    response = HttpResponse(bytes(image), content_type='image/jpeg')
    # An address never gets another photo. A day at most, so that a removed photo doesn't stay for long.
    response['Cache-Control'] = 'private, max-age=86400, immutable'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Content-Security-Policy'] = "default-src 'none'; sandbox"
    response['X-Robots-Tag'] = 'noindex'
    return response
