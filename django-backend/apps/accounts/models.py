from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin


class UserRole(models.TextChoices):
    USER = 'USER', 'User'
    ADMIN = 'ADMIN', 'Admin'


class UserManager(BaseUserManager):
    @classmethod
    def normalize_email(cls, email):
        if not email:
            return ''
        return email.strip().lower()

    def get_by_natural_key(self, username):
        return self.get(**{self.model.USERNAME_FIELD: self.normalize_email(username)})

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("The Email field must be set")
        email = self.normalize_email(email)
        extra_fields.setdefault("role", UserRole.USER)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields["role"] = UserRole.ADMIN

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")

        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    user_id = models.BigAutoField(primary_key=True)
    name = models.CharField(max_length=255, null=True, blank=True)
    email = models.EmailField(unique=True)
    # API-level authority ('USER' or 'ADMIN'); Django admin access uses is_staff / is_superuser.
    role = models.CharField(
        max_length=50,
        choices=UserRole.choices,
        default=UserRole.USER,
    )

    # 'avatar:<name>', 'photo:<token>', or null for the initial. See pictures.py.
    picture = models.CharField(max_length=50, null=True, blank=True, editable=False)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = []

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(role__in=UserRole.values),
                name='accounts_user_valid_role',
            ),
            models.UniqueConstraint(
                Lower('email'),
                name='accounts_user_email_ci_unique',
            ),
        ]

    def save(self, *args, **kwargs):
        if self.email:
            self.email = UserManager.normalize_email(self.email)
        super().save(*args, **kwargs)


class ProfilePhoto(models.Model):
    """In a table of its own, so that reading a user never loads the image."""
    user = models.OneToOneField(User, on_delete=models.CASCADE, primary_key=True, related_name='profile_photo')
    token = models.CharField(max_length=40, unique=True)
    image = models.BinaryField()

    class Meta:
        db_table = 'profile_photos'
