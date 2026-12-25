from decimal import Decimal, InvalidOperation
from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.base import Currency, quantize_money, validate_cancel, validate_period_open
from apps.finance.models import SupplierPayment
from apps.realtime.broadcast import record_audit_and_broadcast
from apps.realtime.models import AuditAction
from apps.warehouse.models import (
    InventoryAudit,
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ProjectStock,
    ReturnRefundMethod,
)


def _apply_stock_in(stock: ProjectStock, qty: Decimal, sec_qty: Decimal | None, total_val: Decimal) -> None:
    new_qty = stock.quantity_remaining + qty
    new_val = quantize_money(stock.total_value_uzs + total_val)
    stock.quantity_remaining = new_qty
    if sec_qty:
        stock.secondary_remaining = stock.secondary_remaining + sec_qty
    stock.total_value_uzs = new_val
    stock.average_unit_price_uzs = quantize_money(new_val / new_qty) if new_qty > 0 else Decimal("0.00")
    stock.save()


def _apply_stock_out(stock: ProjectStock, qty: Decimal, sec_qty: Decimal | None, total_val: Decimal) -> None:
    stock.quantity_remaining = stock.quantity_remaining - qty
    if sec_qty:
        stock.secondary_remaining = max(Decimal("0.00"), stock.secondary_remaining - sec_qty)
    if stock.quantity_remaining == 0:
        stock.secondary_remaining = Decimal("0.00")
        stock.total_value_uzs = Decimal("0.00")
        stock.average_unit_price_uzs = Decimal("0.00")
    else:
        stock.total_value_uzs = max(Decimal("0.00"), quantize_money(stock.total_value_uzs - total_val))
        stock.average_unit_price_uzs = quantize_money(stock.total_value_uzs / stock.quantity_remaining)
    stock.save()


def _get_or_create_locked_stock(project_id: int, material_id: int) -> ProjectStock:
    stock = (
        ProjectStock.objects.select_for_update()
        .filter(project_id=project_id, material_id=material_id)
        .first()
    )
    if stock is None:
        try:
            with transaction.atomic():
                ProjectStock.objects.create(project_id=project_id, material_id=material_id)
        except IntegrityError:
            pass
        stock = ProjectStock.objects.select_for_update().get(project_id=project_id, material_id=material_id)
    return stock


def _resolve_secondary_qty(validated_data: dict) -> Decimal | None:
    mat = validated_data["material"]
    sec_qty = validated_data.get("secondary_quantity")
    if sec_qty is None and mat.secondary_unit and mat.secondary_per_unit > 0:
        return quantize_money(validated_data["quantity"] * mat.secondary_per_unit)
    return sec_qty


def _resolve_movement_data(validated_data: dict, with_price: bool = False) -> dict:
    """Convert non-base input_unit (tonna, kub, metr, dona xlyst) authoritatively to base unit & price."""
    validate_period_open(validated_data.get("date"))
    mat = validated_data["material"]
    input_unit = (validated_data.get("input_unit") or "").strip()
    data = {**validated_data}

    if not input_unit or input_unit == mat.unit:
        if data.get("input_quantity") is not None and (data.get("quantity") is None or "input_quantity" in data):
            data["quantity"] = quantize_money(data["input_quantity"])
        if with_price and data.get("input_unit_price") is not None and (data.get("unit_price") is None or "input_unit_price" in data):
            data["unit_price"] = quantize_money(data["input_unit_price"])
        data["secondary_quantity"] = _resolve_secondary_qty(data)
        return data

    in_qty = data.get("input_quantity") if data.get("input_quantity") is not None else data.get("quantity")
    if in_qty is None or in_qty <= 0:
        raise ValidationError({"input_quantity": "Kiritilayotgan miqdor 0 dan katta bo'lishi kerak."})

    ratio: Decimal | None = None
    sec_qty: Decimal | None = None
    lower_in = input_unit.lower()
    is_piece = lower_in == "dona" or lower_in.startswith("dona (")

    if mat.secondary_unit and input_unit == mat.secondary_unit and mat.secondary_per_unit > 0:
        ratio = Decimal("1") / mat.secondary_per_unit
        sec_qty = quantize_money(in_qty)
    elif mat.standard_length_m > 0 and is_piece and mat.unit.lower() != lower_in:
        if mat.unit.lower() == "metr":
            ratio = mat.standard_length_m
            base_preview = quantize_money(in_qty * ratio)
            sec_qty = (
                quantize_money(base_preview * mat.secondary_per_unit)
                if mat.secondary_unit and mat.secondary_per_unit > 0
                else data.get("secondary_quantity")
            )
        elif mat.secondary_unit.lower() == "metr" and mat.secondary_per_unit > 0:
            ratio = mat.standard_length_m / mat.secondary_per_unit
            sec_qty = quantize_money(in_qty * mat.standard_length_m)
    elif lower_in == "metr" and mat.standard_length_m > 0 and mat.unit.lower() == "dona":
        ratio = Decimal("1") / mat.standard_length_m
        base_preview = quantize_money(in_qty * ratio)
        sec_qty = (
            quantize_money(base_preview * mat.secondary_per_unit)
            if mat.secondary_unit and mat.secondary_per_unit > 0
            else data.get("secondary_quantity")
        )

    if ratio is None or ratio <= 0:
        raise ValidationError({"input_unit": f"'{input_unit}' birligi '{mat.name}' uchun sozlanmagan."})

    base_qty = quantize_money(in_qty * ratio)
    if base_qty < Decimal("0.01"):
        raise ValidationError({"input_quantity": f"Hisoblangan bazaviy miqdor ({base_qty} {mat.unit}) juda kichik."})

    q_in = quantize_money(in_qty)
    if q_in < Decimal("0.01"):
        raise ValidationError({"input_quantity": f"Kiritilgan miqdor ({in_qty}) kamida 0.01 bo'lishi kerak."})

    data["input_unit"] = input_unit
    data["input_quantity"] = q_in
    data["quantity"] = base_qty
    data["secondary_quantity"] = sec_qty

    if with_price:
        in_price = data.get("input_unit_price") if data.get("input_unit_price") is not None else data.get("unit_price")
        if in_price is None or in_price < 0:
            raise ValidationError({"input_unit_price": "Birlik narxi manfiy bo'lishi mumkin emas."})
        try:
            calc_unit_price = quantize_money(in_price / ratio)
        except InvalidOperation:
            raise ValidationError({"input_unit_price": "Birlik narxi juda katta yoki noto'g'ri formatda."})
        if calc_unit_price >= Decimal("1000000000000000"):
            raise ValidationError({"input_unit_price": "Hisoblangan birlik narxi ruxsat etilgan chegaradan oshdi."})
        data["input_unit_price"] = quantize_money(in_price)
        data["unit_price"] = calc_unit_price

    return data


def _calc_income_total_uzs(item: dict, rate: Decimal) -> Decimal:
    if item.get("input_unit") and item.get("input_quantity") is not None and item.get("input_unit_price") is not None:
        return quantize_money(item["input_quantity"] * item["input_unit_price"] * rate)
    return quantize_money(item["quantity"] * item["unit_price"] * rate)


@transaction.atomic
def create_opening_stock(validated_data: dict, user) -> OpeningStock:
    """Record notebook opening warehouse stock without creating cash spend or supplier debt."""
    payload = _resolve_movement_data(validated_data, with_price=False)
    unit_price = quantize_money(payload.get("unit_price_uzs", Decimal("0.00")) or Decimal("0.00"))
    if payload.get("input_unit") and payload.get("input_quantity") and payload["input_unit"] != payload["material"].unit:
        # Convert input unit price to base unit price when entered in secondary/piece unit
        if payload["quantity"] > 0 and unit_price > 0:
            total_val = quantize_money(payload["input_quantity"] * unit_price)
            unit_price = quantize_money(total_val / payload["quantity"])
    payload["unit_price_uzs"] = unit_price

    opening = OpeningStock.objects.create(**payload, created_by=user)
    stock = _get_or_create_locked_stock(opening.project_id, opening.material_id)
    _apply_stock_in(stock, opening.quantity, opening.secondary_quantity, opening.total_value_uzs)

    summary = (
        f"Boshlang'ich ombor qoldig'i — {opening.project.name}: {opening.material.name} "
        f"({opening.quantity} {opening.material.unit})"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="OpeningStock",
        object_id=opening.id,
        project=opening.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return opening


@transaction.atomic
def cancel_opening_stock(opening: OpeningStock, user, reason: str) -> OpeningStock:
    opening = OpeningStock.objects.select_for_update().select_related("project", "material").get(pk=opening.pk)
    clean_reason = validate_cancel(opening, user, reason)
    stock = _get_or_create_locked_stock(opening.project_id, opening.material_id)

    if stock.quantity_remaining < opening.quantity:
        raise ValidationError(
            {
                "detail": (
                    f"Boshlang'ich qoldiqni bekor qilib bo'lmaydi: omborda faqat {stock.quantity_remaining} "
                    f"{opening.material.unit} qolgan."
                )
            }
        )

    _apply_stock_out(stock, opening.quantity, opening.secondary_quantity, opening.total_value_uzs)

    opening.is_cancelled = True
    opening.cancelled_at = timezone.now()
    opening.cancelled_by = user
    opening.cancel_reason = clean_reason
    opening.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    summary = (
        f"BEKOR QILINDI (Boshlang'ich ombor) — {opening.project.name}: {opening.material.name} "
        f"({opening.quantity} {opening.material.unit}). Sabab: {clean_reason}"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="OpeningStock",
        object_id=opening.id,
        project=opening.project,
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    return opening


@transaction.atomic
def create_material_income(validated_data: dict, user) -> MaterialIncome:
    payload = _resolve_movement_data(validated_data, with_price=True)
    currency = payload.get("currency", Currency.UZS)
    rate = Decimal("1.00") if currency == Currency.UZS else payload.get("exchange_rate", Decimal("1.00"))
    total_price_uzs = _calc_income_total_uzs(payload, rate)
    paid_amount_uzs = quantize_money(payload.get("paid_amount_uzs", Decimal("0.00")))

    if paid_amount_uzs < 0:
        raise ValidationError({"paid_amount_uzs": "To'langan summa manfiy bo'lishi mumkin emas."})

    income = MaterialIncome.objects.create(
        **payload,
        total_price_uzs=total_price_uzs,
        created_by=user,
    )

    stock = _get_or_create_locked_stock(income.project_id, income.material_id)
    _apply_stock_in(stock, income.quantity, income.secondary_quantity, income.total_price_uzs)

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
def create_material_income_batch(validated_items: list[dict], total_paid_uzs: Decimal, user) -> list[MaterialIncome]:
    """Save a 1C-style multi-row income document atomically, allocating header payment across rows."""
    paid_remaining = quantize_money(total_paid_uzs)
    if paid_remaining < 0:
        raise ValidationError({"paid_amount_uzs": "To'langan summa manfiy bo'lishi mumkin emas."})

    resolved_items: list[dict] = []
    row_totals: list[Decimal] = []
    for raw_item in validated_items:
        item = _resolve_movement_data(raw_item, with_price=True)
        resolved_items.append(item)
        currency = item.get("currency", Currency.UZS)
        rate = Decimal("1.00") if currency == Currency.UZS else item.get("exchange_rate", Decimal("1.00"))
        row_totals.append(_calc_income_total_uzs(item, rate))

    created: list[MaterialIncome] = []
    last_idx = len(resolved_items) - 1
    for idx, (item, row_total) in enumerate(zip(resolved_items, row_totals)):
        row_paid = paid_remaining if idx == last_idx else min(row_total, paid_remaining)
        paid_remaining = quantize_money(paid_remaining - row_paid)
        created.append(create_material_income({**item, "paid_amount_uzs": row_paid}, user))
    return created


@transaction.atomic
def cancel_material_income(income: MaterialIncome, user, reason: str) -> MaterialIncome:
    income = MaterialIncome.objects.select_for_update().select_related("project", "material").get(pk=income.pk)
    clean_reason = validate_cancel(income, user, reason)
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

    _apply_stock_out(stock, income.quantity, income.secondary_quantity, income.total_price_uzs)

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
    from apps.warehouse.document_service import sync_group_after_child_cancel

    sync_group_after_child_cancel(income, user, clean_reason)
    return income


@transaction.atomic
def create_material_expense(validated_data: dict, user) -> MaterialExpense:
    payload = _resolve_movement_data(validated_data, with_price=False)
    project = payload["project"]
    material = payload["material"]
    quantity = payload["quantity"]
    secondary_qty = payload["secondary_quantity"]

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
    # On full depletion, consume the exact remaining valuation so OSV closes cleanly to 0.00
    if stock.quantity_remaining == quantity:
        total_cost_uzs = stock.total_value_uzs
        if stock.secondary_remaining > 0 and secondary_qty is not None:
            secondary_qty = stock.secondary_remaining
    else:
        total_cost_uzs = min(stock.total_value_uzs, quantize_money(quantity * unit_cost))

    expense = MaterialExpense.objects.create(
        **payload,
        unit_cost_snapshot=unit_cost,
        total_cost_uzs=total_cost_uzs,
        created_by=user,
    )

    _apply_stock_out(stock, quantity, secondary_qty, total_cost_uzs)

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
    expense = MaterialExpense.objects.select_for_update().select_related("project", "material").get(pk=expense.pk)
    clean_reason = validate_cancel(expense, user, reason)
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
    from apps.warehouse.document_service import sync_group_after_child_cancel

    sync_group_after_child_cancel(expense, user, clean_reason)
    return expense


@transaction.atomic
def create_material_transfer(validated_data: dict, user) -> MaterialTransfer:
    payload = _resolve_movement_data(validated_data, with_price=False)
    from_project = payload["from_project"]
    to_project = payload["to_project"]
    material = payload["material"]
    quantity = payload["quantity"]
    secondary_qty = payload["secondary_quantity"]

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
    if from_stock.quantity_remaining == quantity:
        transfer_val = from_stock.total_value_uzs
        if from_stock.secondary_remaining > 0 and secondary_qty is not None:
            secondary_qty = from_stock.secondary_remaining
            payload["secondary_quantity"] = secondary_qty
    else:
        transfer_val = min(from_stock.total_value_uzs, quantize_money(quantity * unit_cost))

    transfer = MaterialTransfer.objects.create(
        **payload,
        unit_cost_snapshot=unit_cost,
        created_by=user,
    )

    _apply_stock_out(from_stock, quantity, secondary_qty, transfer_val)
    _apply_stock_in(to_stock, quantity, secondary_qty, transfer_val)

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
    transfer = (
        MaterialTransfer.objects.select_for_update()
        .select_related("from_project", "to_project", "material")
        .get(pk=transfer.pk)
    )
    clean_reason = validate_cancel(transfer, user, reason)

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
        to_stock.secondary_remaining = Decimal("0.00")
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
    from apps.warehouse.document_service import sync_group_after_child_cancel

    sync_group_after_child_cancel(transfer, user, clean_reason)
    return transfer


def _merge_movement_fields(obj, validated_data: dict, defaults: dict) -> dict:
    merged = {k: validated_data.get(k, getattr(obj, k)) for k in defaults}
    merged["secondary_quantity"] = None
    if (
        "quantity" in validated_data
        and "input_unit" not in validated_data
        and "input_quantity" not in validated_data
    ):
        merged["input_unit"] = ""
        merged["input_quantity"] = None
        if "input_unit_price" in merged:
            merged["input_unit_price"] = None
    elif "input_unit" in validated_data and validated_data["input_unit"] == merged.get("material", getattr(obj, "material", None)).unit:
        if "input_quantity" in validated_data and "quantity" not in validated_data:
            merged["quantity"] = validated_data["input_quantity"]
    if "unit_price" in validated_data and "input_unit_price" not in validated_data and "input_unit_price" in merged:
        merged["input_unit_price"] = None
    return merged


@transaction.atomic
def update_opening_stock(opening: OpeningStock, validated_data: dict, user) -> OpeningStock:
    opening = OpeningStock.objects.select_for_update().select_related("project", "material").get(pk=opening.pk)
    if opening.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan boshlang'ich qoldiqni tahrirlab bo'lmaydi."})

    old_stock = _get_or_create_locked_stock(opening.project_id, opening.material_id)
    if old_stock.quantity_remaining < opening.quantity:
        raise ValidationError(
            {"detail": f"Tahrirlab bo'lmaydi: omborda faqat {old_stock.quantity_remaining} {opening.material.unit} qolgan."}
        )
    _apply_stock_out(old_stock, opening.quantity, opening.secondary_quantity, opening.total_value_uzs)

    merged = _merge_movement_fields(
        opening,
        validated_data,
        {
            "project": None,
            "material": None,
            "quantity": None,
            "input_unit": "",
            "input_quantity": None,
            "unit_price_uzs": Decimal("0.00"),
            "date": None,
            "notes": "",
        },
    )
    payload = _resolve_movement_data(merged, with_price=False)
    unit_price = quantize_money(payload.get("unit_price_uzs", Decimal("0.00")) or Decimal("0.00"))
    if (
        "unit_price_uzs" in validated_data
        and payload.get("input_unit")
        and payload.get("input_quantity")
        and payload["input_unit"] != payload["material"].unit
    ):
        if payload["quantity"] > 0 and unit_price > 0:
            total_val = quantize_money(payload["input_quantity"] * unit_price)
            unit_price = quantize_money(total_val / payload["quantity"])
    payload["unit_price_uzs"] = unit_price

    for attr, val in payload.items():
        setattr(opening, attr, val)
    opening.save()

    new_stock = _get_or_create_locked_stock(opening.project_id, opening.material_id)
    _apply_stock_in(new_stock, opening.quantity, opening.secondary_quantity, opening.total_value_uzs)

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.UPDATE,
        model_name="OpeningStock",
        object_id=opening.id,
        project=opening.project,
        summary=f"Tahrirlandi (Boshlang'ich ombor) — {opening.project.name}: {opening.material.name} ({opening.quantity} {opening.material.unit})",
        event_type="NEW_TRANSACTION",
    )
    return opening


@transaction.atomic
def update_material_income(income: MaterialIncome, validated_data: dict, user) -> MaterialIncome:
    income = MaterialIncome.objects.select_for_update().select_related("project", "material", "supplier").get(pk=income.pk)
    if income.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan kirim hujjatini tahrirlab bo'lmaydi."})

    old_stock = _get_or_create_locked_stock(income.project_id, income.material_id)
    if old_stock.quantity_remaining < income.quantity:
        raise ValidationError(
            {"detail": f"Tahrirlab bo'lmaydi: omborda faqat {old_stock.quantity_remaining} {income.material.unit} qolgan."}
        )
    _apply_stock_out(old_stock, income.quantity, income.secondary_quantity, income.total_price_uzs)

    merged = _merge_movement_fields(
        income,
        validated_data,
        {
            "project": None,
            "material": None,
            "supplier": None,
            "quantity": None,
            "unit_price": None,
            "currency": Currency.UZS,
            "exchange_rate": Decimal("1.00"),
            "input_unit": "",
            "input_quantity": None,
            "input_unit_price": None,
            "size_spec": "",
            "paid_amount_uzs": Decimal("0.00"),
            "payment_method": None,
            "invoice_number": "",
            "date": None,
            "notes": "",
        },
    )
    payload = _resolve_movement_data(merged, with_price=True)
    currency = payload.get("currency", Currency.UZS)
    rate = Decimal("1.00") if currency == Currency.UZS else payload.get("exchange_rate", Decimal("1.00"))
    new_total_price_uzs = _calc_income_total_uzs(payload, rate)
    new_paid = quantize_money(payload.get("paid_amount_uzs", Decimal("0.00")))

    auto_note = f"Kirim #{income.id} bilan birga to'lov"
    auto_pay = SupplierPayment.objects.filter(
        material_income=income, is_cancelled=False, notes=auto_note
    ).first()

    if new_paid < 0:
        raise ValidationError({"paid_amount_uzs": "To'langan summa manfiy bo'lishi mumkin emas."})

    for attr, val in payload.items():
        setattr(income, attr, val)
    income.total_price_uzs = new_total_price_uzs
    income.save()

    if auto_pay is not None:
        if new_paid > 0:
            auto_pay.project = income.project
            auto_pay.supplier = income.supplier
            auto_pay.category = income.material.category
            auto_pay.amount = new_paid
            auto_pay.currency = Currency.UZS
            auto_pay.exchange_rate = Decimal("1.00")
            auto_pay.payment_method = income.payment_method
            auto_pay.date = income.date
            auto_pay.save()
        else:
            auto_pay.is_cancelled = True
            auto_pay.cancelled_at = timezone.now()
            auto_pay.cancelled_by = user
            auto_pay.cancel_reason = f"Kirim #{income.id} tahrirlandi"
            auto_pay.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])
    elif new_paid > 0:
        SupplierPayment.objects.create(
            project=income.project,
            supplier=income.supplier,
            material_income=income,
            category=income.material.category,
            amount=new_paid,
            currency=Currency.UZS,
            exchange_rate=Decimal("1.00"),
            payment_method=income.payment_method,
            date=income.date,
            notes=auto_note,
            created_by=user,
        )

    new_stock = _get_or_create_locked_stock(income.project_id, income.material_id)
    _apply_stock_in(new_stock, income.quantity, income.secondary_quantity, income.total_price_uzs)

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.UPDATE,
        model_name="MaterialIncome",
        object_id=income.id,
        project=income.project,
        summary=f"Tahrirlandi (Kirim #{income.id}) — {income.project.name}: {income.material.name} ({income.quantity} {income.material.unit})",
        event_type="NEW_TRANSACTION",
    )
    return income


@transaction.atomic
def update_material_expense(expense: MaterialExpense, validated_data: dict, user) -> MaterialExpense:
    expense = MaterialExpense.objects.select_for_update().select_related("project", "material").get(pk=expense.pk)
    if expense.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan sarf hujjatini tahrirlab bo'lmaydi."})

    old_stock = _get_or_create_locked_stock(expense.project_id, expense.material_id)
    _apply_stock_in(old_stock, expense.quantity, expense.secondary_quantity, expense.total_cost_uzs)

    merged = _merge_movement_fields(
        expense,
        validated_data,
        {
            "project": None,
            "material": None,
            "quantity": None,
            "input_unit": "",
            "input_quantity": None,
            "block_or_floor": "",
            "date": None,
            "notes": "",
        },
    )
    payload = _resolve_movement_data(merged, with_price=False)
    new_project = payload["project"]
    new_material = payload["material"]
    new_qty = payload["quantity"]
    new_sec = payload["secondary_quantity"]

    new_stock = _get_or_create_locked_stock(new_project.id, new_material.id)
    if new_stock.quantity_remaining < new_qty:
        raise ValidationError(
            {
                "quantity": (
                    f"Omborda yetarli qoldiq yo'q. Mavjud: {new_stock.quantity_remaining} {new_material.unit}, "
                    f"so'ralgan: {new_qty} {new_material.unit}."
                )
            }
        )

    unit_cost = new_stock.average_unit_price_uzs
    if new_stock.quantity_remaining == new_qty:
        total_cost_uzs = new_stock.total_value_uzs
        if new_stock.secondary_remaining > 0 and new_sec is not None:
            new_sec = new_stock.secondary_remaining
            payload["secondary_quantity"] = new_sec
    else:
        total_cost_uzs = min(new_stock.total_value_uzs, quantize_money(new_qty * unit_cost))
    _apply_stock_out(new_stock, new_qty, new_sec, total_cost_uzs)

    for attr, val in payload.items():
        setattr(expense, attr, val)
    expense.unit_cost_snapshot = unit_cost
    expense.total_cost_uzs = total_cost_uzs
    expense.save()

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.UPDATE,
        model_name="MaterialExpense",
        object_id=expense.id,
        project=expense.project,
        summary=f"Tahrirlandi (Sarf #{expense.id}) — {expense.project.name}: {expense.material.name} ({expense.quantity} {expense.material.unit})",
        event_type="NEW_TRANSACTION",
    )
    return expense


@transaction.atomic
def update_material_transfer(transfer: MaterialTransfer, validated_data: dict, user) -> MaterialTransfer:
    transfer = (
        MaterialTransfer.objects.select_for_update()
        .select_related("from_project", "to_project", "material")
        .get(pk=transfer.pk)
    )
    if transfer.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan ko'chirish hujjatini tahrirlab bo'lmaydi."})

    # Reverse old transfer
    first_pid, second_pid = sorted([transfer.from_project_id, transfer.to_project_id])
    first_stock = _get_or_create_locked_stock(first_pid, transfer.material_id)
    second_stock = _get_or_create_locked_stock(second_pid, transfer.material_id)
    old_from = first_stock if first_stock.project_id == transfer.from_project_id else second_stock
    old_to = second_stock if first_stock.project_id == transfer.from_project_id else first_stock

    if old_to.quantity_remaining < transfer.quantity:
        raise ValidationError(
            {
                "detail": (
                    f"Ko'chirishni tahrirlab bo'lmaydi: {transfer.to_project.name} omborida "
                    f"faqat {old_to.quantity_remaining} {transfer.material.unit} qolgan."
                )
            }
        )
    old_val = quantize_money(transfer.quantity * transfer.unit_cost_snapshot)
    _apply_stock_out(old_to, transfer.quantity, transfer.secondary_quantity, old_val)
    _apply_stock_in(old_from, transfer.quantity, transfer.secondary_quantity, old_val)

    merged = _merge_movement_fields(
        transfer,
        validated_data,
        {
            "from_project": None,
            "to_project": None,
            "material": None,
            "quantity": None,
            "input_unit": "",
            "input_quantity": None,
            "date": None,
            "notes": "",
        },
    )
    payload = _resolve_movement_data(merged, with_price=False)
    from_project = payload["from_project"]
    to_project = payload["to_project"]
    material = payload["material"]
    qty = payload["quantity"]
    sec_qty = payload["secondary_quantity"]
    if from_project.id == to_project.id:
        raise ValidationError({"to_project": "Manba va qabul qiluvchi loyiha bir xil bo'lishi mumkin emas."})

    n1, n2 = sorted([from_project.id, to_project.id])
    ns1 = _get_or_create_locked_stock(n1, material.id)
    ns2 = _get_or_create_locked_stock(n2, material.id)
    new_from = ns1 if ns1.project_id == from_project.id else ns2
    new_to = ns2 if ns1.project_id == from_project.id else ns1

    if new_from.quantity_remaining < qty:
        raise ValidationError(
            {"quantity": f"{from_project.name} omborida yetarli qoldiq yo'q. Mavjud: {new_from.quantity_remaining} {material.unit}."}
        )
    unit_cost = new_from.average_unit_price_uzs
    if new_from.quantity_remaining == qty:
        new_val = new_from.total_value_uzs
        if new_from.secondary_remaining > 0 and sec_qty is not None:
            sec_qty = new_from.secondary_remaining
            payload["secondary_quantity"] = sec_qty
    else:
        new_val = min(new_from.total_value_uzs, quantize_money(qty * unit_cost))
    _apply_stock_out(new_from, qty, sec_qty, new_val)
    _apply_stock_in(new_to, qty, sec_qty, new_val)

    for attr, val in payload.items():
        setattr(transfer, attr, val)
    transfer.unit_cost_snapshot = unit_cost
    transfer.save()

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.UPDATE,
        model_name="MaterialTransfer",
        object_id=transfer.id,
        project=transfer.from_project,
        extra_project_ids=[transfer.to_project_id],
        summary=f"Tahrirlandi (Ko'chirish #{transfer.id}): {transfer.material.name} ({transfer.quantity} {transfer.material.unit})",
        event_type="NEW_TRANSACTION",
    )
    return transfer


@transaction.atomic
def create_material_return(validated_data: dict, user) -> MaterialReturn:
    validate_period_open(validated_data.get("date"))
    project = validated_data["project"]
    material = validated_data["material"]
    quantity = quantize_money(validated_data["quantity"])
    stock = _get_or_create_locked_stock(project.id, material.id)

    if stock.quantity_remaining < quantity:
        raise ValidationError(
            {
                "quantity": (
                    f"Qaytarish uchun omborda yetarli qoldiq yo'q. "
                    f"Mavjud: {stock.quantity_remaining} {material.unit}."
                )
            }
        )

    sec_qty = _resolve_secondary_qty({**validated_data, "quantity": quantity})
    unit_price = validated_data.get("unit_price_uzs")
    if unit_price is None or unit_price == Decimal("0.00"):
        unit_price = stock.average_unit_price_uzs
    unit_price = quantize_money(unit_price)
    if stock.quantity_remaining == quantity and unit_price == stock.average_unit_price_uzs:
        total_uzs = stock.total_value_uzs
        if stock.secondary_remaining > 0 and sec_qty is not None:
            sec_qty = stock.secondary_remaining
    else:
        total_uzs = min(stock.total_value_uzs, quantize_money(quantity * unit_price))

    _apply_stock_out(stock, quantity, sec_qty, total_uzs)
    ret = MaterialReturn.objects.create(
        project=project,
        material=material,
        supplier=validated_data["supplier"],
        quantity=quantity,
        secondary_quantity=sec_qty,
        unit_price_uzs=unit_price,
        total_uzs=total_uzs,
        refund_method=validated_data.get("refund_method", ReturnRefundMethod.DEBT_REDUCTION),
        date=validated_data["date"],
        notes=validated_data.get("notes", ""),
        created_by=user,
    )

    summary = (
        f"Mahsulot qaytarildi (Vozvrat) — {project.name}: {material.name} "
        f"({quantity} {material.unit} -> {ret.supplier.name}, {total_uzs:,.2f} so'm)"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="MaterialReturn",
        object_id=ret.id,
        project=project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return ret


@transaction.atomic
def cancel_material_return(ret: MaterialReturn, user, reason: str) -> MaterialReturn:
    ret = MaterialReturn.objects.select_for_update().select_related("project", "material", "supplier").get(pk=ret.pk)
    clean_reason = validate_cancel(ret, user, reason)
    stock = _get_or_create_locked_stock(ret.project_id, ret.material_id)
    _apply_stock_in(stock, ret.quantity, ret.secondary_quantity, ret.total_uzs)

    ret.is_cancelled = True
    ret.cancelled_at = timezone.now()
    ret.cancelled_by = user
    ret.cancel_reason = clean_reason
    ret.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="MaterialReturn",
        object_id=ret.id,
        project=ret.project,
        summary=f"BEKOR QILINDI (Vozvrat #{ret.id}) — {ret.material.name}. Sabab: {clean_reason}",
        event_type="CANCELLED_TRANSACTION",
    )
    return ret


@transaction.atomic
def create_inventory_audit(validated_data: dict, user) -> InventoryAudit:
    validate_period_open(validated_data.get("date"))
    project = validated_data["project"]
    material = validated_data["material"]
    actual_qty = quantize_money(validated_data["actual_quantity"])
    stock = _get_or_create_locked_stock(project.id, material.id)

    system_qty = stock.quantity_remaining
    diff_qty = quantize_money(actual_qty - system_qty)
    unit_cost = stock.average_unit_price_uzs
    if actual_qty == 0 and diff_qty < 0:
        diff_val = -stock.total_value_uzs
    else:
        diff_val = quantize_money(diff_qty * unit_cost)
        if diff_qty < 0:
            diff_val = -min(stock.total_value_uzs, abs(diff_val))
    sec_diff = (
        quantize_money(abs(diff_qty) * material.secondary_per_unit)
        if material.secondary_unit and material.secondary_per_unit > 0 and diff_qty != 0
        else None
    )
    if diff_qty < 0 and actual_qty == 0 and stock.secondary_remaining > 0 and sec_diff is not None:
        sec_diff = stock.secondary_remaining
    elif diff_qty < 0 and sec_diff is not None:
        sec_diff = min(stock.secondary_remaining, sec_diff)

    if diff_qty > 0:
        _apply_stock_in(stock, diff_qty, sec_diff, abs(diff_val))
    elif diff_qty < 0:
        _apply_stock_out(stock, abs(diff_qty), sec_diff, abs(diff_val))

    audit = InventoryAudit.objects.create(
        project=project,
        material=material,
        system_quantity=system_qty,
        actual_quantity=actual_qty,
        difference_quantity=diff_qty,
        unit_cost_snapshot=unit_cost,
        difference_value_uzs=diff_val,
        date=validated_data["date"],
        notes=validated_data.get("notes", ""),
        created_by=user,
    )

    sign = "+" if diff_qty > 0 else ""
    summary = (
        f"Inventarizatsiya — {project.name}: {material.name} "
        f"(Tizim: {system_qty}, Haqiqiy: {actual_qty}, Farq: {sign}{diff_qty} {material.unit})"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="InventoryAudit",
        object_id=audit.id,
        project=project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return audit


@transaction.atomic
def cancel_inventory_audit(audit: InventoryAudit, user, reason: str) -> InventoryAudit:
    audit = InventoryAudit.objects.select_for_update().select_related("project", "material").get(pk=audit.pk)
    clean_reason = validate_cancel(audit, user, reason)
    stock = _get_or_create_locked_stock(audit.project_id, audit.material_id)

    diff = audit.difference_quantity
    sec_diff = (
        quantize_money(abs(diff) * audit.material.secondary_per_unit)
        if audit.material.secondary_unit and audit.material.secondary_per_unit > 0 and diff != 0
        else None
    )
    if diff > 0:
        if stock.quantity_remaining < diff:
            raise ValidationError(
                {"detail": f"Inventarizatsiyani bekor qilib bo'lmaydi: omborda faqat {stock.quantity_remaining} qolgan."}
            )
        _apply_stock_out(stock, diff, sec_diff, abs(audit.difference_value_uzs))
    elif diff < 0:
        _apply_stock_in(stock, abs(diff), sec_diff, abs(audit.difference_value_uzs))

    audit.is_cancelled = True
    audit.cancelled_at = timezone.now()
    audit.cancelled_by = user
    audit.cancel_reason = clean_reason
    audit.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="InventoryAudit",
        object_id=audit.id,
        project=audit.project,
        summary=f"BEKOR QILINDI (Inventarizatsiya #{audit.id}) — {audit.material.name}. Sabab: {clean_reason}",
        event_type="CANCELLED_TRANSACTION",
    )
    return audit
