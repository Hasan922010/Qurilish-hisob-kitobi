from decimal import Decimal
from django.core.exceptions import PermissionDenied
from django.db import connection, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.base import Currency, quantize_money, validate_period_open
from apps.finance.models import (
    ApartmentAllowance,
    HousePurchase,
    HousePurchasePayment,
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.finance.serializers import (
    ApartmentAllowanceSerializer,
    HousePurchasePaymentSerializer,
    HousePurchaseSerializer,
    ProjectExpenseSerializer,
    ProjectRevenueSerializer,
    SupplierPaymentSerializer,
    WorkerPayrollSerializer,
)
from apps.finance.services import (
    cancel_finance_record,
    cancel_house_purchase,
    create_apartment_allowance,
    create_house_purchase,
    create_house_purchase_payment,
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
    DocumentType.HOUSE_PURCHASE: (
        HousePurchaseSerializer,
        "house_purchases",
        lambda g: cancel_house_purchase,
        "",
    ),
    DocumentType.HOUSE_PAYMENT: (
        HousePurchasePaymentSerializer,
        "house_payments",
        lambda g: cancel_finance_record,
        "Uy to'lovi",
    ),
    DocumentType.ALLOWANCE: (
        ApartmentAllowanceSerializer,
        "apartment_allowances",
        lambda g: cancel_finance_record,
        "Kvartira puli",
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
    DocumentType.HOUSE_PURCHASE: lambda h: {},
    DocumentType.HOUSE_PAYMENT: lambda h: {},
    DocumentType.ALLOWANCE: lambda h: {},
}

SINGLE_CREATOR = {
    DocumentType.EXPENSE: create_material_expense,
    DocumentType.TRANSFER: create_material_transfer,
    DocumentType.PAYMENT: create_supplier_payment,
    DocumentType.PAYROLL: create_worker_payroll,
    DocumentType.EXTRA: create_project_expense,
    DocumentType.REVENUE: create_project_revenue,
    DocumentType.HOUSE_PURCHASE: create_house_purchase,
    DocumentType.HOUSE_PAYMENT: create_house_purchase_payment,
    DocumentType.ALLOWANCE: create_apartment_allowance,
}


def generate_doc_number(doc_type: str, doc_date) -> str:
    """Atomically issue sequential 1C-style document numbers: PREFIX-YYYY-NNNN."""
    prefix = DOC_TYPE_PREFIXES.get(doc_type, "DOC")
    year = doc_date.year if hasattr(doc_date, "year") else int(str(doc_date)[:4])
    stem = f"{prefix}-{year}-"
    # Serialize first-of-stem & concurrent sequence allocation on PostgreSQL (rows may not exist yet)
    if connection.vendor == "postgresql":
        with connection.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", [stem])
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
    if proj_id is None and records:
        proj_id = getattr(records[0], "project_id", None) or getattr(records[0], "from_project_id", None)
    if sec_proj_id is None and records:
        sec_proj_id = getattr(records[0], "to_project_id", None)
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


def _child_to_row_dict(doc_type: str, c) -> dict:
    """Serialize a live posted child record back to a canonical DocumentGroup row dict."""
    if doc_type == DocumentType.INCOME:
        return {
            "material": c.material_id,
            "supplier": c.supplier_id,
            "input_unit": c.input_unit,
            "input_quantity": f"{c.input_quantity}" if c.input_quantity is not None else None,
            "quantity": f"{c.quantity}",
            "secondary_quantity": f"{c.secondary_quantity}" if c.secondary_quantity is not None else None,
            "size_spec": c.size_spec,
            "input_unit_price": f"{c.input_unit_price}" if c.input_unit_price is not None else None,
            "unit_price": f"{c.unit_price}",
            "invoice_number": c.invoice_number,
        }
    if doc_type == DocumentType.EXPENSE:
        return {
            "material": c.material_id,
            "input_unit": c.input_unit,
            "input_quantity": f"{c.input_quantity}" if c.input_quantity is not None else None,
            "quantity": f"{c.quantity}",
            "secondary_quantity": f"{c.secondary_quantity}" if c.secondary_quantity is not None else None,
            "block_or_floor": c.block_or_floor,
        }
    if doc_type == DocumentType.TRANSFER:
        return {
            "material": c.material_id,
            "input_unit": c.input_unit,
            "input_quantity": f"{c.input_quantity}" if c.input_quantity is not None else None,
            "quantity": f"{c.quantity}",
            "secondary_quantity": f"{c.secondary_quantity}" if c.secondary_quantity is not None else None,
        }
    if doc_type == DocumentType.PAYMENT:
        return {"supplier": c.supplier_id, "category": c.category_id, "amount": f"{c.amount}"}
    if doc_type == DocumentType.PAYROLL:
        return {
            "brigade": c.brigade_id,
            "worker_or_brigade_name": c.worker_or_brigade_name,
            "work_description": c.work_description,
            "accrued_amount_uzs": f"{c.accrued_amount_uzs}",
            "paid_amount_uzs": f"{c.paid_amount_uzs}",
            "currency": Currency.UZS,
            "exchange_rate": "1.00",
        }
    if doc_type == DocumentType.EXTRA:
        return {"category": c.category, "title": c.title, "amount": f"{c.amount}"}
    if doc_type == DocumentType.HOUSE_PURCHASE:
        init_pay = c.payments.filter(is_cancelled=False).order_by("id").first()
        return {
            "project": c.project_id,
            "owner_name": c.owner_name,
            "owner_phone": c.owner_phone,
            "house_address": c.house_address,
            "cadastral_number": c.cadastral_number,
            "agreed_price": f"{c.agreed_price}",
            "currency": c.currency,
            "exchange_rate": f"{c.exchange_rate}",
            "paid_amount_uzs": f"{init_pay.amount_uzs}" if init_pay else "0",
            "payment_method": init_pay.payment_method if init_pay else "CASH",
            "date": c.date.isoformat(),
            "notes": c.notes,
        }
    if doc_type == DocumentType.HOUSE_PAYMENT:
        return {
            "house_purchase": c.house_purchase_id,
            "amount": f"{c.amount}",
            "currency": c.currency,
            "exchange_rate": f"{c.exchange_rate}",
            "payment_method": c.payment_method,
            "date": c.date.isoformat(),
            "notes": c.notes,
        }
    if doc_type == DocumentType.ALLOWANCE:
        return {
            "project": c.project_id,
            "house_purchase": c.house_purchase_id,
            "recipient_name": c.recipient_name,
            "recipient_phone": c.recipient_phone,
            "period_month": c.period_month,
            "amount": f"{c.amount}",
            "currency": c.currency,
            "exchange_rate": f"{c.exchange_rate}",
            "payment_method": c.payment_method,
            "date": c.date.isoformat(),
            "notes": c.notes,
        }
    return {
        "source_type": c.source_type,
        "payer_name": c.payer_name,
        "apartment_info": c.apartment_info,
        "amount": f"{c.amount}",
    }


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
    from apps.base import merge_batch_row
    from apps.finance.models import ExpenseType

    ctx = {"active_expense_codes": set(ExpenseType.objects.filter(is_cancelled=False).values_list("code", flat=True))} if group.doc_type == DocumentType.EXTRA else {}
    validated_items = []
    for idx, row in enumerate(raw_rows, start=1):
        s = ser_cls(data=merge_batch_row(row, defaults), context=ctx)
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
    active_children_qs = getattr(group, rel_name).filter(is_cancelled=False).order_by("id")
    if group.doc_type == DocumentType.HOUSE_PURCHASE:
        active_children_qs = active_children_qs.prefetch_related("payments")
    active_children = list(active_children_qs)
    if active_children:
        group.rows_payload = _sanitize_json([_child_to_row_dict(group.doc_type, c) for c in active_children])
        active_children[0].__class__.objects.filter(pk__in=[c.pk for c in active_children]).update(doc_group=None)
    for child in active_children:
        if label:
            cancel_fn(child, user, reason, label)
        else:
            cancel_fn(child, user, reason)

    group.status = DocumentStatus.DRAFT
    group.save(update_fields=["status", "rows_payload", "updated_at"])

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
def sync_document_group(
    group: DocumentGroup,
    *,
    date_val=None,
    header_data: dict | None = None,
    rows_data: list[dict] | None = None,
    extra_rows: list[dict] | None = None,
    user,
) -> DocumentGroup:
    """Append new rows or atomically re-post edited rows INSIDE the exact same DocumentGroup/doc_number."""
    group = DocumentGroup.objects.select_for_update().get(pk=group.pk)
    if group.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan hujjatni tahrirlab bo'lmaydi."})

    next_date = date_val or group.date
    validate_period_open(group.date)
    validate_period_open(next_date)
    merged_header = {**(group.header_payload or {}), **(header_data or {}), "date": str(next_date)}

    if group.status == DocumentStatus.DRAFT:
        save_draft_group(
            group=group,
            doc_type=group.doc_type,
            date_val=next_date,
            header_data=merged_header,
            rows_data=rows_data or group.rows_payload,
            user=user,
        )
        return post_document_group(group, user)

    # POSTED + append-only: preserve existing rows and attach extra rows to the SAME DocumentGroup
    if extra_rows is not None and len(extra_rows) > 0:
        if user.role == UserRole.OPERATOR and group.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi yaratgan hujjatga qator qo'sha oladi.")
        ser_cls, rel_name, _, _ = CHILD_MODEL_CONFIG[group.doc_type]
        if group.doc_type == DocumentType.TRANSFER:
            merged_header["from_project"] = group.project_id
            merged_header["to_project"] = group.secondary_project_id
        else:
            merged_header["project"] = group.project_id

        defaults = HEADER_CREATE_DEFAULTS[group.doc_type](merged_header)
        from apps.base import merge_batch_row
        from apps.finance.models import ExpenseType

        ctx = {"active_expense_codes": set(ExpenseType.objects.filter(is_cancelled=False).values_list("code", flat=True))} if group.doc_type == DocumentType.EXTRA else {}
        validated_extra = []
        for idx, row in enumerate(extra_rows, start=1):
            s = ser_cls(data=merge_batch_row(row, defaults), context=ctx)
            if not s.is_valid():
                first_err = next(iter(s.errors.values()))
                msg = first_err[0] if isinstance(first_err, list) and first_err else str(first_err)
                raise ValidationError({"detail": f"Yangi {idx}-qator: {msg}"})
            validated_extra.append(s.validated_data)

        if group.doc_type == DocumentType.INCOME:
            old_paid = quantize_money(Decimal(str((group.header_payload or {}).get("paid_amount_uzs") or "0.00")))
            new_paid = quantize_money(Decimal(str(merged_header.get("paid_amount_uzs") or old_paid)))
            extra_paid = max(Decimal("0.00"), quantize_money(new_paid - old_paid))
            created = create_material_income_batch(validated_extra, extra_paid, user)
            merged_header["paid_amount_uzs"] = f"{max(old_paid, new_paid):.2f}"
        else:
            fn = SINGLE_CREATOR[group.doc_type]
            created = [fn(item, user) for item in validated_extra]

        if created:
            cls = created[0].__class__
            cls.objects.filter(pk__in=[r.pk for r in created]).update(doc_group=group)

        active_children = list(getattr(group, rel_name).filter(is_cancelled=False).order_by("id"))
        group.date = next_date
        group.header_payload = _sanitize_json(merged_header)
        group.rows_payload = _sanitize_json([_child_to_row_dict(group.doc_type, c) for c in active_children])
        group.notes = merged_header.get("notes") or group.notes
        group.save(update_fields=["date", "header_payload", "rows_payload", "notes", "updated_at"])

        record_audit_and_broadcast(
            user=user,
            action=AuditAction.UPDATE,
            model_name="DocumentGroup",
            object_id=group.id,
            project=group.project,
            summary=f"Hujjatga +{len(created)} ta qator qo'shildi ({group.doc_number})",
            event_type="NEW_TRANSACTION",
        )
        return group

    # Full atomic edit/replace of a POSTED DocumentGroup (preserves doc_number!)
    if not rows_data:
        raise ValidationError({"rows_payload": "Kamida bitta qator kiritilishi kerak."})
    if user.role == UserRole.OPERATOR:
        settings = SystemSettings.get_solo()
        if not settings.allow_operator_edit or not settings.allow_operator_cancel:
            raise PermissionDenied("Operator uchun o'tkazilgan hujjatni o'zgartirish ruxsati o'chirilgan.")
        if group.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi yaratgan hujjatni tahrirlay oladi.")

    unpost_document_group(group, user, reason=f"Hujjat {group.doc_number} tahrirlandi")
    save_draft_group(
        group=group,
        doc_type=group.doc_type,
        date_val=next_date,
        header_data=merged_header,
        rows_data=rows_data,
        user=user,
    )
    return post_document_group(group, user)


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


def sync_group_after_child_cancel(child, user, reason: str) -> None:
    """Cancel parent POSTED DocumentGroup when its final active child row is individually cancelled."""
    doc_group_id = getattr(child, "doc_group_id", None)
    if not doc_group_id:
        return
    group = DocumentGroup.objects.select_for_update().filter(pk=doc_group_id, is_cancelled=False).first()
    if not group or group.status != DocumentStatus.POSTED:
        return
    cfg = CHILD_MODEL_CONFIG.get(group.doc_type)
    if not cfg:
        return
    _, rel_name, _, _ = cfg
    if not getattr(group, rel_name).filter(is_cancelled=False).exists():
        group.status = DocumentStatus.CANCELLED
        group.is_cancelled = True
        group.cancelled_at = timezone.now()
        group.cancelled_by = user
        group.cancel_reason = (reason or "Barcha qatorlar bekor qilingan").strip()
        group.save(
            update_fields=["status", "is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"]
        )
