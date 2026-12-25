from django.conf import settings
from django.db import models


class AuditAction(models.TextChoices):
    CREATE = "CREATE", "Yaratildi"
    UPDATE = "UPDATE", "Tahrirlandi"
    CANCEL = "CANCEL", "Bekor qilindi"
    TRANSFER = "TRANSFER", "Ko'chirildi"


class AuditLog(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="audit_logs",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="audit_logs",
    )
    action = models.CharField(max_length=16, choices=AuditAction.choices, db_index=True)
    model_name = models.CharField(max_length=64, db_index=True)
    object_id = models.PositiveBigIntegerField()
    summary = models.TextField()
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-timestamp", "-id"]
        indexes = [
            models.Index(fields=["-timestamp", "-id"], name="rt_audit_order_idx"),
            models.Index(fields=["project", "-timestamp", "-id"], name="rt_audit_proj_order_idx"),
            models.Index(fields=["user", "-timestamp", "-id"], name="rt_audit_user_order_idx"),
        ]

    def __str__(self) -> str:
        return f"[{self.action}] {self.model_name}#{self.object_id}: {self.summary[:60]}"
