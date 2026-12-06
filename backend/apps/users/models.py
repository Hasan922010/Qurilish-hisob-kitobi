from django.contrib.auth.models import AbstractUser
from django.db import models


class UserRole(models.TextChoices):
    SUPERADMIN = "SUPERADMIN", "Superadmin"
    OPERATOR = "OPERATOR", "Operator (Kirim-chiqim kirituvchi)"
    DIRECTOR = "DIRECTOR", "Boshliq (Direktor)"
    ACCOUNTANT = "ACCOUNTANT", "Bosh hisobchi"
    PROJECT_MANAGER = "PROJECT_MANAGER", "Obyekt boshlig'i (Prorab)"


class User(AbstractUser):
    role = models.CharField(
        max_length=24,
        choices=UserRole.choices,
        default=UserRole.OPERATOR,
        db_index=True,
    )
    phone = models.CharField(max_length=32, blank=True, default="")
    full_name = models.CharField(max_length=150, blank=True, default="")
    assigned_projects = models.ManyToManyField(
        "projects.ConstructionProject",
        blank=True,
        related_name="assigned_users",
    )

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.full_name or self.username} ({self.role})"
