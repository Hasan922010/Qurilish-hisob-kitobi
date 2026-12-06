from decimal import Decimal
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.base import Currency, quantize_money
from apps.finance.models import SupplierPayment
from apps.realtime.broadcast import record_audit_and_broadcast
from apps.realtime.models import AuditAction
from apps.users.models import UserRole
from apps.warehouse.models import MaterialExpense, MaterialIncome, MaterialTransfer, ProjectStock


def _get_or_create_locked_stock(project_id: int, material_id: int) -> ProjectStock:
    stock = (
        ProjectStock.objects.select_for_update()
        .filter(project_id=project_id, material_id=material_id)
        .first()
    )
    if stock is None:
        stock = ProjectStock.objects.create(project_id=project_id, material_id=material_id)
        stock = ProjectStock.objects.select_for_update().get(pk=stock.pk)
    return stock


def _check_cancel_permission(obj, user, reason: str) -> str:
    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise ValidationError({"cancel_reason": "Bekor qilish sababi majburiy."})
    if obj.is_cancelled:
        raise ValidationError({"detail": "Bu yozuv allaqachon bekor qilingan."})
    if user.role == UserRole.OPERATOR and obj.created_by_id != user.id:
        raise PermissionDenied("Operator faqat o'zi kiritgan yozuvni bekor qila oladi.")
    return clean_reason


@transaction.atomic
def create_material_income(validated_data: dict, user) -> MaterialIncome:
    currency = validated_data.get("currency", Currency.UZS)
    rate = Decimal("1.00") if currency == Currency.UZS else validated_data.get("exchange_rate", Decimal("1.00"))
    quantity = validated_data["quantity"]
    unit_price = validated_data["unit_price"]
    total_price_uzs = quantize_money(quantity * unit_price * rate)
    paid_amount_uzs = quantize_money(validated_data.get("paid_amount_uzs", Decimal("0.00")))

    if paid_amount_uzs > total_price_uzs:
        raise ValidationError(
            {"paid_amount_uzs": "To'langan summa jami kirim summasidan katta bo'lishi mumkin emas."}
        )

    income = MaterialIncome.objects.create(
        **validated_data,
        total_price_uzs=total_price_uzs,
        created_by=user,
    )

    stock = _get_or_create_locked_stock(income.project_id, income.material_id)
    new_qty = stock.quantity_remaining + income.quantity
    new_val = quantize_money(stock.total_value_uzs + income.total_price_uzs)
    stock.quantity_remaining = new_qty
    if income.secondary_quantity:
        stock.secondary_remaining = stock.secondary_remaining + income.secondary_quantity
    stock.total_value_uzs = new_val
    stock.average_unit_price_uzs = quantize_money(new_val / new_qty) if new_qty > 0 else Decimal("0.00")
    stock.save()

    if paid_amount_uzs > 0:
        SupplierPayment.objects.create(
            project=income.project,
            supplier=income.supplier,
            material_income=income,
            category=income.material.category,
            amount=paid_amount_uzs,
            currency=Currency.UZS,
            exchange_rate=Decimal("1.00"),
            payment_method=income.payment_method,
            date=income.date,
            notes=f"Kirim #{income.id} bilan birga to'lov",
            created_by=user,
        )

    summary = (
        f"{income.project.name}: {income.material.name} — {income.quantity} {income.material.unit} "
        f"kirim qilindi (Jami: {income.total_price_uzs:,.2f} so'm, To'landi: {paid_amount_uzs:,.2f} so'm)"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="MaterialIncome",
        object_id=income.id,
        project=income.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return income


@transaction.atomic
def cancel_material_income(income: MaterialIncome, user, reason: str) -> MaterialIncome:
    clean_reason = _check_cancel_permission(income, user, reason)
    stock = _get_or_create_locked_stock(income.project_id, income.material_id)

    if stock.quantity_remaining < income.quantity:
        raise ValidationError(
            {
                "detail": (
                    f"Kirimni bekor qilib bo'lmaydi: omborda faqat {stock.quantity_remaining} "
                    f"{income.material.unit} qolgan (kirim miqdori: {income.quantity})."
                )
            }
        )

    stock.quantity_remaining = stock.quantity_remaining - income.quantity
    if income.secondary_quantity:
        stock.secondary_remaining = max(Decimal("0.00"), stock.secondary_remaining - income.secondary_quantity)
    if stock.quantity_remaining == 0:
        stock.total_value_uzs = Decimal("0.00")
        stock.average_unit_price_uzs = Decimal("0.00")
    else:
        stock.total_value_uzs = max(Decimal("0.00"), quantize_money(stock.total_value_uzs - income.total_price_uzs))
        stock.average_unit_price_uzs = quantize_money(stock.total_value_uzs / stock.quantity_remaining)
    stock.save()

    now = timezone.now()
    income.is_cancelled = True
    income.cancelled_at = now
    income.cancelled_by = user
    income.cancel_reason = clean_reason
    income.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    # Cancel any linked automatic/direct SupplierPayments for this income
    SupplierPayment.objects.filter(material_income=income, is_cancelled=False).update(
        is_cancelled=True,
        cancelled_at=now,
        cancelled_by=user,
        cancel_reason=f"Kirim #{income.id} bekor qilingani sababli: {clean_reason}",
    )

    summary = (
        f"BEKOR QILINDI — {income.project.name}: {income.material.name} ({income.quantity} {income.material.unit}). "
        f"Sabab: {clean_reason}"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="MaterialIncome",
        object_id=income.id,
        project=income.project,
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    return income


@transaction.atomic
def create_material_expense(validated_data: dict, user) -> MaterialExpense:
    project = validated_data["project"]
    material = validated_data["material"]
    quantity = validated_data["quantity"]
    secondary_qty = validated_data.get("secondary_quantity")

    stock = _get_or_create_locked_stock(project.id, material.id)
    if stock.quantity_remaining < quantity:
        raise ValidationError(
            {
                "quantity": (
                    f"Omborda yetarli qoldiq yo'q. Mavjud: {stock.quantity_remaining} {material.unit}, "
                    f"so'ralgan: {quantity} {material.unit}."
                )
            }
        )

    unit_cost = stock.average_unit_price_uzs
    total_cost_uzs = quantize_money(quantity * unit_cost)

    expense = MaterialExpense.objects.create(
        **validated_data,
        unit_cost_snapshot=unit_cost,
        total_cost_uzs=total_cost_uzs,
        created_by=user,
    )

    stock.quantity_remaining = stock.quantity_remaining - quantity
    if secondary_qty:
        stock.secondary_remaining = max(Decimal("0.00"), stock.secondary_remaining - secondary_qty)
    if stock.quantity_remaining == 0:
        stock.total_value_uzs = Decimal("0.00")
    else:
        stock.total_value_uzs = max(Decimal("0.00"), quantize_money(stock.total_value_uzs - total_cost_uzs))
    stock.save()

    low_alert = None
    if material.min_stock_alert > 0 and stock.quantity_remaining <= material.min_stock_alert:
        low_alert = {
            "project_id": project.id,
            "project_name": project.name,
            "material_name": material.name,
            "remaining": str(stock.quantity_remaining),
            "min_alert": str(material.min_stock_alert),
            "unit": material.unit,
        }

    summary = (
        f"{project.name}: {material.name} — {quantity} {material.unit} sarflandi "
        f"({expense.block_or_floor or 'obyekt ichida'})"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="MaterialExpense",
        object_id=expense.id,
        project=project,
        summary=summary,
        event_type="NEW_TRANSACTION",
        low_stock_alert=low_alert,
    )
    return expense


@transaction.atomic
def cancel_material_expense(expense: MaterialExpense, user, reason: str) -> MaterialExpense:
    clean_reason = _check_cancel_permission(expense, user, reason)
    stock = _get_or_create_locked_stock(expense.project_id, expense.material_id)

    stock.quantity_remaining = stock.quantity_remaining + expense.quantity
    if expense.secondary_quantity:
        stock.secondary_remaining = stock.secondary_remaining + expense.secondary_quantity
    stock.total_value_uzs = quantize_money(stock.total_value_uzs + expense.total_cost_uzs)
    if stock.quantity_remaining > 0:
        stock.average_unit_price_uzs = quantize_money(stock.total_value_uzs / stock.quantity_remaining)
    stock.save()

    expense.is_cancelled = True
    expense.cancelled_at = timezone.now()
    expense.cancelled_by = user
    expense.cancel_reason = clean_reason
    expense.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    summary = (
        f"BEKOR QILINDI (Sarf) — {expense.project.name}: {expense.material.name} "
        f"({expense.quantity} {expense.material.unit}). Sabab: {clean_reason}"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="MaterialExpense",
        object_id=expense.id,
        project=expense.project,
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    return expense


@transaction.atomic
def create_material_transfer(validated_data: dict, user) -> MaterialTransfer:
    from_project = validated_data["from_project"]
    to_project = validated_data["to_project"]
    material = validated_data["material"]
    quantity = validated_data["quantity"]
    secondary_qty = validated_data.get("secondary_quantity")

    if from_project.id == to_project.id:
        raise ValidationError({"to_project": "Manba va qabul qiluvchi loyiha bir xil bo'lishi mumkin emas."})

    # Lock in deterministic project_id order to avoid deadlocks under concurrency
    first_pid, second_pid = sorted([from_project.id, to_project.id])
    first_stock = _get_or_create_locked_stock(first_pid, material.id)
    second_stock = _get_or_create_locked_stock(second_pid, material.id)
    from_stock = first_stock if first_stock.project_id == from_project.id else second_stock
    to_stock = second_stock if first_stock.project_id == from_project.id else first_stock

    if from_stock.quantity_remaining < quantity:
        raise ValidationError(
            {
                "quantity": (
                    f"{from_project.name} omborida yetarli qoldiq yo'q. "
                    f"Mavjud: {from_stock.quantity_remaining} {material.unit}."
                )
            }
        )

    unit_cost = from_stock.average_unit_price_uzs
    transfer_val = quantize_money(quantity * unit_cost)

    transfer = MaterialTransfer.objects.create(
        **validated_data,
        unit_cost_snapshot=unit_cost,
        created_by=user,
    )

    from_stock.quantity_remaining = from_stock.quantity_remaining - quantity
    if secondary_qty:
        from_stock.secondary_remaining = max(Decimal("0.00"), from_stock.secondary_remaining - secondary_qty)
    from_stock.total_value_uzs = (
        Decimal("0.00")
        if from_stock.quantity_remaining == 0
        else max(Decimal("0.00"), quantize_money(from_stock.total_value_uzs - transfer_val))
    )
    from_stock.save()

    new_to_qty = to_stock.quantity_remaining + quantity
    new_to_val = quantize_money(to_stock.total_value_uzs + transfer_val)
    to_stock.quantity_remaining = new_to_qty
    if secondary_qty:
        to_stock.secondary_remaining = to_stock.secondary_remaining + secondary_qty
    to_stock.total_value_uzs = new_to_val
    to_stock.average_unit_price_uzs = quantize_money(new_to_val / new_to_qty) if new_to_qty > 0 else Decimal("0.00")
    to_stock.save()

    low_alert = None
    if material.min_stock_alert > 0 and from_stock.quantity_remaining <= material.min_stock_alert:
        low_alert = {
            "project_id": from_project.id,
            "project_name": from_project.name,
            "material_name": material.name,
            "remaining": str(from_stock.quantity_remaining),
            "min_alert": str(material.min_stock_alert),
            "unit": material.unit,
        }

    summary = (
        f"Ko'chirish: {material.name} ({quantity} {material.unit}) "
        f"{from_project.name} → {to_project.name}"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.TRANSFER,
        model_name="MaterialTransfer",
        object_id=transfer.id,
        project=from_project,
        extra_project_ids=[to_project.id],
        summary=summary,
        event_type="NEW_TRANSACTION",
        low_stock_alert=low_alert,
    )
    return transfer


@transaction.atomic
def cancel_material_transfer(transfer: MaterialTransfer, user, reason: str) -> MaterialTransfer:
    clean_reason = _check_cancel_permission(transfer, user, reason)

    first_pid, second_pid = sorted([transfer.from_project_id, transfer.to_project_id])
    first_stock = _get_or_create_locked_stock(first_pid, transfer.material_id)
    second_stock = _get_or_create_locked_stock(second_pid, transfer.material_id)
    from_stock = first_stock if first_stock.project_id == transfer.from_project_id else second_stock
    to_stock = second_stock if first_stock.project_id == transfer.from_project_id else first_stock

    if to_stock.quantity_remaining < transfer.quantity:
        raise ValidationError(
            {
                "detail": (
                    f"Ko'chirishni bekor qilib bo'lmaydi: {transfer.to_project.name} omborida "
                    f"faqat {to_stock.quantity_remaining} {transfer.material.unit} qolgan."
                )
            }
        )

    transfer_val = quantize_money(transfer.quantity * transfer.unit_cost_snapshot)

    to_stock.quantity_remaining = to_stock.quantity_remaining - transfer.quantity
    if transfer.secondary_quantity:
        to_stock.secondary_remaining = max(Decimal("0.00"), to_stock.secondary_remaining - transfer.secondary_quantity)
    if to_stock.quantity_remaining == 0:
        to_stock.total_value_uzs = Decimal("0.00")
        to_stock.average_unit_price_uzs = Decimal("0.00")
    else:
        to_stock.total_value_uzs = max(Decimal("0.00"), quantize_money(to_stock.total_value_uzs - transfer_val))
        to_stock.average_unit_price_uzs = quantize_money(to_stock.total_value_uzs / to_stock.quantity_remaining)
    to_stock.save()

    from_stock.quantity_remaining = from_stock.quantity_remaining + transfer.quantity
    if transfer.secondary_quantity:
        from_stock.secondary_remaining = from_stock.secondary_remaining + transfer.secondary_quantity
    from_stock.total_value_uzs = quantize_money(from_stock.total_value_uzs + transfer_val)
    if from_stock.quantity_remaining > 0:
        from_stock.average_unit_price_uzs = quantize_money(from_stock.total_value_uzs / from_stock.quantity_remaining)
    from_stock.save()

    transfer.is_cancelled = True
    transfer.cancelled_at = timezone.now()
    transfer.cancelled_by = user
    transfer.cancel_reason = clean_reason
    transfer.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    summary = (
        f"BEKOR QILINDI (Ko'chirish) — {transfer.material.name} ({transfer.quantity} {transfer.material.unit}) "
        f"{transfer.from_project.name} → {transfer.to_project.name}. Sabab: {clean_reason}"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="MaterialTransfer",
        object_id=transfer.id,
        project=transfer.from_project,
        extra_project_ids=[transfer.to_project_id],
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    return transfer
