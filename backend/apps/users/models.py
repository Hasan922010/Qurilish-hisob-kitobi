from decimal import Decimal
from django.contrib.auth.models import AbstractUser
from django.core.validators import MinValueValidator
from django.db import models


class UserRole(models.TextChoices):
    SUPERADMIN = "SUPERADMIN", "Superadmin"
    OPERATOR = "OPERATOR", "Operator (Kirim-chiqim kirituvchi)"
    DIRECTOR = "DIRECTOR", "Boshliq (Direktor)"
    ACCOUNTANT = "ACCOUNTANT", "Bosh hisobchi"
    PROJECT_MANAGER = "PROJECT_MANAGER", "Obyekt boshlig'i (Prorab)"
    OBSERVER = "OBSERVER", "Kuzatuvchi (Faqat ko'rish)"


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


class SystemSettings(models.Model):
    """Singleton application & financial configuration (always pk=1)."""

    company_name = models.CharField(max_length=150, default="BinoHisob")
    company_subtitle = models.CharField(max_length=150, default="Qurilish nazorati")
    company_phone = models.CharField(max_length=32, blank=True, default="")
    company_address = models.CharField(max_length=300, blank=True, default="")
    company_inn = models.CharField(max_length=32, blank=True, default="")
    default_usd_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("12850.00"),
        validators=[MinValueValidator(Decimal("1.00"))],
    )
    default_currency = models.CharField(
        max_length=3,
        choices=[("UZS", "UZS"), ("USD", "USD")],
        default="UZS",
    )
    low_stock_alerts_enabled = models.BooleanField(default=True)
    allow_operator_cancel = models.BooleanField(default=True)
    allow_operator_edit = models.BooleanField(default=False)
    period_lock_date = models.DateField(null=True, blank=True)
    is_test_mode = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Tizim sozlamalari"
        verbose_name_plural = "Tizim sozlamalari"

    @classmethod
    def get_solo(cls) -> "SystemSettings":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self) -> str:
        return f"{self.company_name} sozlamalari"
