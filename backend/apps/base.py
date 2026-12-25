from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import migrations, models, transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class FlexiblePagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 500


MAX_BATCH_ITEMS = 500
_BATCH_ENFORCED_KEYS = {"project", "date", "from_project", "to_project"}


def merge_batch_row(row: dict, header_defaults: dict) -> dict:
    """Merge header defaults without letting optional header defaults override row-level currency/notes."""
    base_defaults = {k: v for k, v in header_defaults.items() if v is not None}
    return {
        **base_defaults,
        **{k: v for k, v in row.items() if k not in _BATCH_ENFORCED_KEYS or not base_defaults.get(k)},
    }


def quantize_money(value: Decimal) -> Decimal:
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def validate_period_open(doc_date) -> None:
    """Reject mutations dated on or before SystemSettings.period_lock_date."""
    if doc_date is None:
        return
    from datetime import date as date_cls, datetime as dt_cls

    if isinstance(doc_date, dt_cls):
        doc_date = doc_date.date()
    elif isinstance(doc_date, str):
        try:
            doc_date = date_cls.fromisoformat(doc_date)
        except ValueError:
            raise ValidationError({"date": "Sana formati noto'g'ri (YYYY-MM-DD bo'lishi kerak)."})
    from apps.users.models import SystemSettings

    lock_date = SystemSettings.get_solo().period_lock_date
    if lock_date and doc_date <= lock_date:
        raise ValidationError(
            {"date": f"Bu davr yopilgan (blokka qo'yilgan sana: {lock_date.isoformat()})."}
        )


def validate_cancel(obj, user, reason: str) -> str:
    clean = (reason or "").strip()
    if not clean:
        raise ValidationError({"cancel_reason": "Bekor qilish sababi majburiy."})
    if obj.is_cancelled:
        raise ValidationError({"detail": "Bu yozuv allaqachon bekor qilingan."})
    validate_period_open(getattr(obj, "date", None))
    if user.role == "OPERATOR":
        from apps.users.models import SystemSettings

        if not SystemSettings.get_solo().allow_operator_cancel:
            raise PermissionDenied("Operatorlar uchun yozuvni bekor qilish sozlamalarda o'chirilgan.")
        if obj.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan yozuvni bekor qila oladi.")
    return clean


def serialize_created_records(viewset, created: list) -> list:
    """Re-fetch created objects through viewset queryset so annotations/select_related prevent N+1 queries."""
    if not created:
        return []
    order = {obj.pk: idx for idx, obj in enumerate(created)}
    fetched = sorted(viewset.get_queryset().filter(pk__in=order.keys()), key=lambda obj: order[obj.pk])
    return viewset.get_serializer(fetched, many=True).data


def validate_batch_items(viewset, raw_items, header_defaults: dict) -> list[dict]:
    """Validate batch row list (capped at MAX_BATCH_ITEMS) and merge with header defaults."""
    if not isinstance(raw_items, list) or len(raw_items) == 0:
        raise ValidationError({"items": "Kamida bitta qator kiritilishi kerak."})
    if len(raw_items) > MAX_BATCH_ITEMS:
        raise ValidationError({"items": f"Bitta hujjatda maksimal {MAX_BATCH_ITEMS} ta qator bo'lishi mumkin."})

    validated_items: list[dict] = []
    for idx, row in enumerate(raw_items, start=1):
        if not isinstance(row, dict):
            raise ValidationError({"detail": f"{idx}-qator ma'lumoti noto'g'ri."})
        merged_row = merge_batch_row(row, header_defaults)
        serializer = viewset.get_serializer(data=merged_row)
        if not serializer.is_valid():
            first_err = next(iter(serializer.errors.values()))
            msg = first_err[0] if isinstance(first_err, list) and first_err else str(first_err)
            raise ValidationError({"detail": f"{idx}-qator: {msg}"})
        validated_items.append(serializer.validated_data)
    return validated_items


def execute_batch_create(
    viewset,
    request,
    header_defaults: dict,
    creator_fn,
    doc_type: str | None = None,
) -> Response:
    """Validate and atomically create a 1C-style multi-row document via existing serializer & service."""
    if not isinstance(request.data, dict):
        raise ValidationError({"detail": "So'rov tanasi JSON obyekt bo'lishi kerak."})
    raw_items = request.data.get("items")
    validated_items = validate_batch_items(viewset, raw_items, header_defaults)

    created = []
    doc_group = None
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

        if doc_type and created:
            from apps.warehouse.document_service import create_posted_group_for_records

            doc_group = create_posted_group_for_records(
                doc_type=doc_type,
                header_data=dict(request.data) if isinstance(request.data, dict) else header_defaults,
                raw_rows=raw_items,
                records=created,
                user=request.user,
            )

    payload = {"count": len(created), "results": serialize_created_records(viewset, created)}
    if doc_group is not None:
        payload["doc_group"] = doc_group.id
        payload["doc_number"] = doc_group.doc_number
        payload["doc_status"] = doc_group.status
    return Response(payload, status=status.HTTP_201_CREATED)


def soft_archive_catalog(
    obj, user, has_active_links: bool, active_msg: str, reason: str = "Boshqaruvdan o'chirildi"
) -> Response:
    """Safely archive an unused catalog row (never hard-deleting PROTECT-linked history)."""
    if getattr(obj, "is_system", False):
        raise ValidationError({"detail": "Asosiy tizim yozuvini o'chirib bo'lmaydi."})
    if has_active_links:
        raise ValidationError({"detail": active_msg})
    obj.is_cancelled = True
    obj.cancelled_at = timezone.now()
    obj.cancelled_by = user
    obj.cancel_reason = reason
    obj.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])
    return Response(status=status.HTTP_204_NO_CONTENT)


class AdminCrudTransactionMixin:
    """Enables SUPERADMIN update (PATCH/PUT) and soft-delete (DELETE -> cancel) cleanly."""

    _update_fn = None
    _cancel_fn = None
    _cancel_label = ""

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        validate_period_open(getattr(instance, "date", None))
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        validate_period_open(serializer.validated_data.get("date"))
        updated = self._update_fn(instance, serializer.validated_data, request.user)
        return Response(self.get_serializer(updated).data)

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        reason = (request.data.get("cancel_reason") if isinstance(request.data, dict) else None) or "Admin tomonidan o'chirildi"
        if self._cancel_label:
            updated = self._cancel_fn(obj, request.user, reason, self._cancel_label)
        else:
            updated = self._cancel_fn(obj, request.user, reason)
        return Response(self.get_serializer(updated).data, status=status.HTTP_200_OK)


class Currency(models.TextChoices):
    UZS = "UZS", "UZS (so'm)"
    USD = "USD", "USD ($)"


class PaymentMethod(models.TextChoices):
    CASH = "CASH", "Naqd pul"
    BANK_TRANSFER = "BANK_TRANSFER", "Shotdan o'tkazilgan pul"


class SafeAddIndexConcurrently(migrations.AddIndex):
    """Create/drop index CONCURRENTLY on PostgreSQL to avoid write locks, falling back cleanly on SQLite."""

    atomic = False

    def database_forwards(self, app_label, schema_editor, from_state, to_state):
        model = to_state.apps.get_model(app_label, self.model_name)
        if self.allow_migrate_model(schema_editor.connection.alias, model):
            if schema_editor.connection.vendor == "postgresql":
                schema_editor.add_index(model, self.index, concurrently=True)
            else:
                schema_editor.add_index(model, self.index)

    def database_backwards(self, app_label, schema_editor, from_state, to_state):
        model = from_state.apps.get_model(app_label, self.model_name)
        if self.allow_migrate_model(schema_editor.connection.alias, model):
            if schema_editor.connection.vendor == "postgresql":
                schema_editor.remove_index(model, self.index, concurrently=True)
            else:
                schema_editor.remove_index(model, self.index)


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
