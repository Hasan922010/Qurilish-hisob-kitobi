from decimal import Decimal
from django.db import models
from apps.base import TrackedModel


class ProjectStatus(models.TextChoices):
    PLANNING = "PLANNING", "Rejalashtirish"
    ACTIVE = "ACTIVE", "Jarayonda"
    PAUSED = "PAUSED", "To'xtatilgan"
    COMPLETED = "COMPLETED", "Tugallangan"


class ConstructionProject(TrackedModel):
    name = models.CharField(max_length=200)
    code = models.CharField(max_length=40, unique=True, db_index=True)
    address = models.CharField(max_length=300, blank=True, default="")
    floors_count = models.PositiveIntegerField(default=9)
    blocks_count = models.PositiveIntegerField(default=1)
    start_date = models.DateField()
    planned_end_date = models.DateField(null=True, blank=True)
    budget_limit = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    status = models.CharField(
        max_length=16,
        choices=ProjectStatus.choices,
        default=ProjectStatus.ACTIVE,
        db_index=True,
    )

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.code} — {self.name}"
