from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer as SimpleJWTRefreshSerializer
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import UserManager, UserRole

User = get_user_model()


class RegisterSerializer(serializers.ModelSerializer):
    name = serializers.CharField(required=False, allow_blank=True, allow_null=True, default='User')

    class Meta:
        model = User
        fields = ('email', 'password', 'name')
        extra_kwargs = {'password': {'write_only': True}}

    def validate_name(self, value):
        cleaned = (value or '').strip()
        return cleaned if cleaned else 'User'

    def validate_email(self, value):
        normalized = UserManager.normalize_email(value)
        if not normalized:
            raise serializers.ValidationError("The Email field must be set.")
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("A user with that email already exists.", code='duplicate_email')
        return normalized

    def validate_password(self, value):
        email = UserManager.normalize_email(self.initial_data.get('email', ''))
        name = (self.initial_data.get('name', '') or '').strip() or 'User'
        candidate_user = User(email=email, name=name)
        try:
            validate_password(value, user=candidate_user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages))
        return value

    def create(self, validated_data):
        # Always enforce USER role on public registration; ignore any client-supplied privilege fields.
        name = (validated_data.get('name') or '').strip() or 'User'
        try:
            with transaction.atomic():
                return User.objects.create_user(
                    email=validated_data['email'],
                    password=validated_data['password'],
                    name=name,
                    role=UserRole.USER,
                )
        except IntegrityError as exc:
            cause = exc.__cause__
            pgcode = getattr(cause, 'pgcode', None)
            constraint_name = getattr(getattr(cause, 'diag', None), 'constraint_name', None)
            if pgcode in (None, '23505') and constraint_name in {
                'accounts_user_email_ci_unique',
                'accounts_user_email_key',
            }:
                raise serializers.ValidationError(
                    {'email': ['A user with that email already exists.']},
                    code='duplicate_email',
                )
            raise


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        email = UserManager.normalize_email(attrs.get('email', ''))
        password = attrs.get('password', '')

        # Generic error for unknown email, wrong password, or inactive user (prevents user enumeration).
        user = authenticate(request=self.context.get('request'), username=email, password=password)
        if user is None or not user.is_active:
            raise AuthenticationFailed("Invalid email or password.")

        refresh = RefreshToken.for_user(user)
        return {
            'token': str(refresh.access_token),
            'tokenType': 'Bearer',
            'userId': user.user_id,
            'name': user.name,
            'email': user.email,
            'role': user.role,
            'picture': picture_address(user.picture),
            'refreshToken': str(refresh),
        }


class RefreshTokenSerializer(serializers.Serializer):
    refreshToken = serializers.CharField(required=False, write_only=True)
    refresh = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs):
        raw_token = attrs.get('refreshToken') or attrs.get('refresh')
        if not raw_token:
            raise serializers.ValidationError({'refreshToken': ['This field is required.']})

        jwt_serializer = SimpleJWTRefreshSerializer(data={'refresh': raw_token})
        try:
            jwt_serializer.is_valid(raise_exception=True)
        except TokenError as exc:
            raise AuthenticationFailed(str(exc))
        except User.DoesNotExist:
            # The account was deleted after this token was issued.
            raise AuthenticationFailed('No active account found for the given token.')

        validated = jwt_serializer.validated_data
        return {
            'token': validated['access'],
            'tokenType': 'Bearer',
            'refreshToken': validated.get('refresh', raw_token),
        }


class LogoutSerializer(serializers.Serializer):
    refreshToken = serializers.CharField(required=False, write_only=True)
    refresh = serializers.CharField(required=False, write_only=True)

    def validate(self, attrs):
        raw_token = attrs.get('refreshToken') or attrs.get('refresh')
        if not raw_token:
            raise serializers.ValidationError({'refreshToken': ['This field is required.']})
        try:
            token = RefreshToken(raw_token)
            token.check_blacklist()
        except TokenError:
            raise serializers.ValidationError({'refreshToken': ['Token is invalid or expired.']})

        request = self.context.get('request')
        auth_user = getattr(request, 'user', None)
        token_user_id = token.get(api_settings.USER_ID_CLAIM)

        if (
            token_user_id is None
            or not auth_user
            or not auth_user.is_authenticated
            or str(token_user_id) != str(getattr(auth_user, 'user_id', ''))
        ):
            raise PermissionDenied('You do not have permission to revoke this token.')

        token.blacklist()
        return attrs


def picture_address(picture):
    """'avatar:popcorn', the address of a photo on this server, or None."""
    kind, _, name = (picture or '').partition(':')
    return f'/pictures/{name}.jpg' if kind == 'photo' else picture


class PictureField(serializers.CharField):
    def __init__(self, **kwargs):
        super().__init__(read_only=True, **kwargs)

    def to_representation(self, value):
        return picture_address(value)


class UserProfileSerializer(serializers.ModelSerializer):
    picture = PictureField()
    userId = serializers.IntegerField(source='user_id', read_only=True)

    class Meta:
        model = User
        fields = ('userId', 'name', 'email', 'role', 'picture')
        read_only_fields = fields


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """What people may change about themselves. Email and role are not among it."""
    name = serializers.CharField(max_length=255)

    class Meta:
        model = User
        fields = ('name',)


class PasswordChangeSerializer(serializers.Serializer):
    currentPassword = serializers.CharField(write_only=True, trim_whitespace=False)
    newPassword = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        user = self.context['request'].user
        if not user.check_password(attrs['currentPassword']):
            raise serializers.ValidationError({'currentPassword': ['Your current password is not right.']})
        if attrs['newPassword'] == attrs['currentPassword']:
            raise serializers.ValidationError({'newPassword': ['The new password is the same as the current one.']})
        try:
            validate_password(attrs['newPassword'], user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'newPassword': list(exc.messages)})
        return attrs

    def save(self):
        """Sets the password, ends every session of this person and returns the tokens of a new one."""
        user = self.context['request'].user
        with transaction.atomic():
            user.set_password(self.validated_data['newPassword'])
            user.save(update_fields=['password'])
            BlacklistedToken.objects.bulk_create(
                [BlacklistedToken(token=token) for token in OutstandingToken.objects.filter(user=user)],
                ignore_conflicts=True,
            )
            refresh = RefreshToken.for_user(user)
        return {'token': str(refresh.access_token), 'tokenType': 'Bearer', 'refreshToken': str(refresh)}


class PublicUserSerializer(serializers.ModelSerializer):
    """What other users may see about someone: never email or role."""
    picture = PictureField()
    userId = serializers.IntegerField(source='user_id', read_only=True)

    class Meta:
        model = User
        fields = ('userId', 'name', 'picture')
        read_only_fields = fields
