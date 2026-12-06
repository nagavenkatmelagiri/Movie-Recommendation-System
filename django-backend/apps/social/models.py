from django.db import models
from django.conf import settings
from django.db.models import F, Q

class Follow(models.Model):
    id = models.BigAutoField(primary_key=True)
    follower = models.ForeignKey(
        settings.AUTH_USER_MODEL, 
        on_delete=models.CASCADE, 
        db_column='follower_id',
        related_name='following'
    )
    following = models.ForeignKey(
        settings.AUTH_USER_MODEL, 
        on_delete=models.CASCADE, 
        db_column='following_id',
        related_name='followers'
    )

    class Meta:
        db_table = 'follows'
        constraints = [
            models.UniqueConstraint(fields=['follower', 'following'], name='unique_follow_relationship'),
            models.CheckConstraint(condition=~Q(follower=F('following')), name='prevent_self_follow')
        ]

    def __str__(self):
        return f"{self.follower} follows {self.following}"
