from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import models, transaction
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class FlexiblePagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 1000


def quantize_money(value: Decimal) -> Decimal:
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def validate_cancel(obj, user, reason: str) -> str:
    clean = (reason or "").strip()
    if not clean:
        raise ValidationError({"cancel_reason": "Bekor qilish sababi majburiy."})
    if obj.is_cancelled:
        raise ValidationError({"detail": "Bu yozuv allaqachon bekor qilingan."})
    if user.role == "OPERATOR":
        from apps.users.models import SystemSettings

        if not SystemSettings.get_solo().allow_operator_cancel:
            raise PermissionDenied("Operatorlar uchun yozuvni bekor qilish sozlamalarda o'chirilgan.")
        if obj.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan yozuvni bekor qila oladi.")
    return clean


def execute_batch_create(viewset, request, header_defaults: dict, creator_fn) -> Response:
    """Validate and atomically create a 1C-style multi-row document via existing serializer & service."""
    raw_items = request.data.get("items")
    if not isinstance(raw_items, list) or len(raw_items) == 0:
        raise ValidationError({"items": "Kamida bitta qator kiritilishi kerak."})

    validated_items: list[dict] = []
    for idx, row in enumerate(raw_items, start=1):
        if not isinstance(row, dict):
            raise ValidationError({"detail": f"{idx}-qator ma'lumoti noto'g'ri."})
        serializer = viewset.get_serializer(data={**row, **header_defaults})
        if not serializer.is_valid():
            first_err = next(iter(serializer.errors.values()))
            msg = first_err[0] if isinstance(first_err, list) and first_err else str(first_err)
            raise ValidationError({"detail": f"{idx}-qator: {msg}"})
        validated_items.append(serializer.validated_data)

    created = []
    with transaction.atomic():
        for idx, vdata in enumerate(validated_items, start=1):
            try:
                created.append(creator_fn(vdata, request.user))
            except ValidationError as exc:
                detail = exc.detail
                msg = (
                    next(iter(detail.values()))[0]
                    if isinstance(detail, dict) and isinstance(next(iter(detail.values())), list)
                    else str(detail)
                )
                raise ValidationError({"detail": f"{idx}-qator: {msg}"})

    return Response(
        {"count": len(created), "results": viewset.get_serializer(created, many=True).data},
        status=status.HTTP_201_CREATED,
    )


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
