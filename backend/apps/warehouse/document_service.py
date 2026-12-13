from decimal import Decimal
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.base import Currency, quantize_money, validate_period_open
from apps.finance.models import ProjectExpense, ProjectRevenue, SupplierPayment, WorkerPayroll
from apps.finance.serializers import (
    ProjectExpenseSerializer,
    ProjectRevenueSerializer,
    SupplierPaymentSerializer,
    WorkerPayrollSerializer,
)
from apps.finance.services import (
    cancel_finance_record,
    create_project_expense,
    create_project_revenue,
    create_supplier_payment,
    create_worker_payroll,
)
from apps.projects.models import ConstructionProject
from apps.realtime.broadcast import record_audit_and_broadcast
from apps.realtime.models import AuditAction
from apps.users.models import SystemSettings, UserRole
from apps.warehouse.models import (
    DOC_TYPE_PREFIXES,
    DocumentGroup,
    DocumentStatus,
    DocumentType,
    MaterialExpense,
    MaterialIncome,
    MaterialTransfer,
)
from apps.warehouse.serializers import (
    MaterialExpenseSerializer,
    MaterialIncomeSerializer,
    MaterialTransferSerializer,
)
from apps.warehouse.services import (
    cancel_material_expense,
    cancel_material_income,
    cancel_material_transfer,
    create_material_expense,
    create_material_income_batch,
    create_material_transfer,
)

CHILD_MODEL_CONFIG = {
    DocumentType.INCOME: (
        MaterialIncomeSerializer,
        "incomes",
        lambda g: cancel_material_income,
        "",
    ),
    DocumentType.EXPENSE: (
        MaterialExpenseSerializer,
        "expenses",
        lambda g: cancel_material_expense,
        "",
    ),
    DocumentType.TRANSFER: (
        MaterialTransferSerializer,
        "transfers",
        lambda g: cancel_material_transfer,
        "",
    ),
    DocumentType.PAYMENT: (
        SupplierPaymentSerializer,
        "supplier_payments",
        lambda g: cancel_finance_record,
        "Yetkazib beruvchiga to'lov",
    ),
    DocumentType.PAYROLL: (
        WorkerPayrollSerializer,
        "payrolls",
        lambda g: cancel_finance_record,
        "Ish haqi",
    ),
    DocumentType.EXTRA: (
        ProjectExpenseSerializer,
        "project_expenses",
        lambda g: cancel_finance_record,
        "Xarajat",
    ),
    DocumentType.REVENUE: (
        ProjectRevenueSerializer,
        "project_revenues",
        lambda g: cancel_finance_record,
        "Pul yig'imi",
    ),
}

HEADER_CREATE_DEFAULTS = {
    DocumentType.INCOME: lambda h: {
        "project": h.get("project"),
        "date": h.get("date"),
        "currency": h.get("currency", Currency.UZS),
        "exchange_rate": h.get("exchange_rate", "1.00"),
        "payment_method": h.get("payment_method", "BANK_TRANSFER"),
        "notes": h.get("notes") or "",
        "paid_amount_uzs": "0.00",
    },
    DocumentType.EXPENSE: lambda h: {
        "project": h.get("project"),
        "date": h.get("date"),
        "notes": h.get("notes") or "",
    },
    DocumentType.TRANSFER: lambda h: {
        "from_project": h.get("from_project") or h.get("project"),
        "to_project": h.get("to_project") or h.get("secondary_project"),
        "date": h.get("date"),
        "notes": h.get("notes") or "",
    },
    DocumentType.PAYMENT: lambda h: {
        "project": h.get("project"),
        "date": h.get("date"),
        "currency": h.get("currency", Currency.UZS),
        "exchange_rate": h.get("exchange_rate", "1.00"),
        "payment_method": h.get("payment_method", "BANK_TRANSFER"),
        "notes": h.get("notes") or "",
    },
    DocumentType.PAYROLL: lambda h: {
        "project": h.get("project"),
        "date": h.get("date"),
        "currency": h.get("currency", Currency.UZS),
        "exchange_rate": h.get("exchange_rate", "1.00"),
        "payment_method": h.get("payment_method", "CASH"),
        "brigade": h.get("brigade"),
        "worker_or_brigade_name": h.get("worker_or_brigade_name") or "",
        "notes": h.get("notes") or "",
    },
    DocumentType.EXTRA: lambda h: {
        "project": h.get("project"),
        "date": h.get("date"),
        "currency": h.get("currency", Currency.UZS),
        "exchange_rate": h.get("exchange_rate", "1.00"),
        "payment_method": h.get("payment_method", "CASH"),
        "notes": h.get("notes") or "",
    },
    DocumentType.REVENUE: lambda h: {
        "project": h.get("project"),
        "date": h.get("date"),
        "currency": h.get("currency", Currency.UZS),
        "exchange_rate": h.get("exchange_rate", "1.00"),
        "payment_method": h.get("payment_method", "CASH"),
        "notes": h.get("notes") or "",
    },
}

SINGLE_CREATOR = {
    DocumentType.EXPENSE: create_material_expense,
    DocumentType.TRANSFER: create_material_transfer,
    DocumentType.PAYMENT: create_supplier_payment,
    DocumentType.PAYROLL: create_worker_payroll,
    DocumentType.EXTRA: create_project_expense,
    DocumentType.REVENUE: create_project_revenue,
}


def generate_doc_number(doc_type: str, doc_date) -> str:
    """Atomically issue sequential 1C-style document numbers: PREFIX-YYYY-NNNN."""
    prefix = DOC_TYPE_PREFIXES.get(doc_type, "DOC")
    year = doc_date.year if hasattr(doc_date, "year") else int(str(doc_date)[:4])
    stem = f"{prefix}-{year}-"
    existing = (
        DocumentGroup.objects.select_for_update()
        .filter(doc_number__startswith=stem)
        .values_list("doc_number", flat=True)
    )
    max_seq = 0
    for code in existing:
        tail = code[len(stem):]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{stem}{max_seq + 1:04d}"


def _extract_group_projects(doc_type: str, header_data: dict) -> tuple[int | None, int | None]:
    if doc_type == DocumentType.TRANSFER:
        return header_data.get("from_project") or header_data.get("project"), (
            header_data.get("to_project") or header_data.get("secondary_project")
        )
    return header_data.get("project"), None


def _sanitize_json(value):
    if isinstance(value, dict):
        return {str(k): _sanitize_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_json(v) for v in value]
    if hasattr(value, "pk"):
        return value.pk
    if isinstance(value, Decimal):
        return f"{value}"
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


@transaction.atomic
def create_posted_group_for_records(
    *,
    doc_type: str,
    header_data: dict,
    raw_rows: list[dict],
    records: list,
    user,
) -> DocumentGroup:
    """Create a POSTED DocumentGroup alongside batch records and link all child rows."""
    doc_date = records[0].date if records else header_data.get("date")
    proj_id, sec_proj_id = _extract_group_projects(doc_type, header_data)
    doc_number = (header_data.get("doc_number") or "").strip() or generate_doc_number(doc_type, doc_date)
    clean_header = _sanitize_json({k: v for k, v in header_data.items() if k != "items"})
    group = DocumentGroup.objects.create(
        doc_type=doc_type,
        doc_number=doc_number,
        status=DocumentStatus.POSTED,
        project_id=proj_id,
        secondary_project_id=sec_proj_id,
        date=doc_date,
        notes=header_data.get("notes") or "",
        header_payload=clean_header,
        rows_payload=_sanitize_json(raw_rows),
        created_by=user,
    )
    if records:
        cls = records[0].__class__
        cls.objects.filter(pk__in=[r.pk for r in records]).update(doc_group=group)
        for rec in records:
            rec.doc_group = group
    return group


@transaction.atomic
def save_draft_group(
    *,
    group: DocumentGroup | None,
    doc_type: str,
    date_val,
    header_data: dict,
    rows_data: list[dict],
    user,
    doc_number: str = "",
) -> DocumentGroup:
    validate_period_open(date_val)
    if not isinstance(rows_data, list) or len(rows_data) == 0:
        raise ValidationError({"rows_payload": "Kamida bitta qator kiritilishi kerak."})

    proj_id, sec_proj_id = _extract_group_projects(doc_type, {**header_data, "date": date_val})
    if group is not None:
        group = DocumentGroup.objects.select_for_update().get(pk=group.pk)
        if group.is_cancelled:
            raise ValidationError({"detail": "Bekor qilingan hujjatni tahrirlab bo'lmaydi."})
        if group.status == DocumentStatus.POSTED:
            raise ValidationError(
                {"detail": "O'tkazilgan hujjatni tahrirlash uchun avval o'tkazishni bekor qiling (Otmena provedeniya)."}
            )
        if user.role == UserRole.OPERATOR and group.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'z qoralamasini tahrirlay oladi.")
        group.doc_type = doc_type
        group.date = date_val
        group.project_id = proj_id
        group.secondary_project_id = sec_proj_id
        group.notes = header_data.get("notes") or ""
        group.header_payload = _sanitize_json(header_data)
        group.rows_payload = _sanitize_json(rows_data)
        if doc_number.strip():
            group.doc_number = doc_number.strip()
        group.save()
        return group

    num = doc_number.strip() or generate_doc_number(doc_type, date_val)
    group = DocumentGroup.objects.create(
        doc_type=doc_type,
        doc_number=num,
        status=DocumentStatus.DRAFT,
        project_id=proj_id,
        secondary_project_id=sec_proj_id,
        date=date_val,
        notes=header_data.get("notes") or "",
        header_payload=_sanitize_json(header_data),
        rows_payload=_sanitize_json(rows_data),
        created_by=user,
    )
    return group


@transaction.atomic
def post_document_group(group: DocumentGroup, user) -> DocumentGroup:
    group = DocumentGroup.objects.select_for_update().get(pk=group.pk)
    if group.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan hujjatni o'tkazib bo'lmaydi."})
    if group.status == DocumentStatus.POSTED:
        raise ValidationError({"detail": "Bu hujjat allaqachon o'tkazilgan."})
    if user.role == UserRole.OPERATOR and group.created_by_id != user.id:
        raise PermissionDenied("Operator faqat o'z qoralamasini o'tkaza oladi.")
    validate_period_open(group.date)

    raw_rows = group.rows_payload or []
    if not raw_rows:
        raise ValidationError({"rows_payload": "O'tkazish uchun kamida bitta qator bo'lishi kerak."})

    header = {**group.header_payload, "date": group.date.isoformat(), "notes": group.notes}
    if group.project_id:
        header.setdefault("project", group.project_id)
    if group.secondary_project_id:
        header.setdefault("secondary_project", group.secondary_project_id)

    defaults = HEADER_CREATE_DEFAULTS[group.doc_type](header)
    ser_cls, _, _, _ = CHILD_MODEL_CONFIG[group.doc_type]
    validated_items = []
    for idx, row in enumerate(raw_rows, start=1):
        s = ser_cls(data={**row, **defaults})
        if not s.is_valid():
            first_err = next(iter(s.errors.values()))
            msg = first_err[0] if isinstance(first_err, list) and first_err else str(first_err)
            raise ValidationError({"detail": f"{idx}-qator: {msg}"})
        validated_items.append(s.validated_data)

    if group.doc_type == DocumentType.INCOME:
        paid_uzs = quantize_money(Decimal(str(header.get("paid_amount_uzs") or "0.00")))
        created = create_material_income_batch(validated_items, paid_uzs, user)
    else:
        fn = SINGLE_CREATOR[group.doc_type]
        created = [fn(item, user) for item in validated_items]

    if created:
        cls = created[0].__class__
        cls.objects.filter(pk__in=[r.pk for r in created]).update(doc_group=group)

    group.status = DocumentStatus.POSTED
    group.save(update_fields=["status", "updated_at"])

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="DocumentGroup",
        object_id=group.id,
        project=group.project,
        summary=f"Hujjat o'tkazildi ({group.doc_number} — {group.get_doc_type_display()}, {len(created)} qator)",
        event_type="NEW_TRANSACTION",
    )
    return group


@transaction.atomic
def unpost_document_group(group: DocumentGroup, user, reason: str = "O'tkazish bekor qilindi") -> DocumentGroup:
    group = DocumentGroup.objects.select_for_update().get(pk=group.pk)
    if group.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan hujjat ustida amal bajarib bo'lmaydi."})
    if group.status != DocumentStatus.POSTED:
        raise ValidationError({"detail": "Faqat o'tkazilgan hujjatning o'tkazishini bekor qilish mumkin."})
    validate_period_open(group.date)

    if user.role == UserRole.OPERATOR:
        settings = SystemSettings.get_solo()
        if not settings.allow_operator_cancel or not settings.allow_operator_edit:
            raise PermissionDenied("Operator uchun o'tkazishni bekor qilish ruxsati o'chirilgan.")
        if group.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi yaratgan hujjatni qoralamaga qaytara oladi.")

    _, rel_name, cancel_getter, label = CHILD_MODEL_CONFIG[group.doc_type]
    cancel_fn = cancel_getter(group)
    active_children = list(getattr(group, rel_name).filter(is_cancelled=False).order_by("id"))
    for child in active_children:
        if label:
            cancel_fn(child, user, reason, label)
        else:
            cancel_fn(child, user, reason)
        child.doc_group = None
        child.save(update_fields=["doc_group"])

    group.status = DocumentStatus.DRAFT
    group.save(update_fields=["status", "updated_at"])

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.UPDATE,
        model_name="DocumentGroup",
        object_id=group.id,
        project=group.project,
        summary=f"O'tkazish bekor qilindi (Qoralamaga qaytdi): {group.doc_number}",
        event_type="CANCELLED_TRANSACTION",
    )
    return group


@transaction.atomic
def cancel_document_group(group: DocumentGroup, user, reason: str) -> DocumentGroup:
    group = DocumentGroup.objects.select_for_update().get(pk=group.pk)
    if group.is_cancelled:
        raise ValidationError({"detail": "Bu hujjat allaqachon bekor qilingan."})
    clean = (reason or "").strip()
    if not clean:
        raise ValidationError({"cancel_reason": "Bekor qilish sababi majburiy."})
    validate_period_open(group.date)
    if user.role == UserRole.OPERATOR:
        if not SystemSettings.get_solo().allow_operator_cancel:
            raise PermissionDenied("Operatorlar uchun bekor qilish o'chirilgan.")
        if group.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan hujjatni bekor qila oladi.")

    if group.status == DocumentStatus.POSTED:
        _, rel_name, cancel_getter, label = CHILD_MODEL_CONFIG[group.doc_type]
        cancel_fn = cancel_getter(group)
        for child in list(getattr(group, rel_name).filter(is_cancelled=False).order_by("id")):
            if label:
                cancel_fn(child, user, clean, label)
            else:
                cancel_fn(child, user, clean)

    group.status = DocumentStatus.CANCELLED
    group.is_cancelled = True
    group.cancelled_at = timezone.now()
    group.cancelled_by = user
    group.cancel_reason = clean
    group.save(
        update_fields=["status", "is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"]
    )
    return group
