from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.db import models


def quantize_money(value: Decimal) -> Decimal:
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


class Currency(models.TextChoices):
    UZS = "UZS", "UZS (so'm)"
    USD = "USD", "USD ($)"


class PaymentMethod(models.TextChoices):
    CASH = "CASH", "Naqd pul"
    BANK_TRANSFER = "BANK_TRANSFER", "Shotdan o'tkazilgan pul"


class TrackedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="%(app_label)s_%(class)s_created",
    )
    is_cancelled = models.BooleanField(default=False, db_index=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="%(app_label)s_%(class)s_cancelled",
    )
    cancel_reason = models.TextField(blank=True, default="")

    class Meta:
        abstract = True
