from datetime import date
from decimal import Decimal
from django.db.models import Q
from django.utils import timezone

from apps.base import PaymentMethod, quantize_money
from apps.finance.models import (
    ApartmentAllowance,
    Brigade,
    DebtorPayment,
    DirectorCashDirection,
    DirectorCashFlow,
    HousePurchasePayment,
    OpeningSupplierDebt,
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.warehouse.models import (
    InventoryAudit,
    Material,
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ReturnRefundMethod,
    Supplier,
)

ZERO = Decimal("0.00")


def _apply_scope(qs, project_ids, operator_user, project_field="project", date_to: date | None = None):
    qs = qs.filter(is_cancelled=False)
    if date_to is not None:
        qs = qs.filter(date__lte=date_to)
    if project_ids is not None:
        qs = qs.filter(**{f"{project_field}_id__in": project_ids})
    if operator_user is not None:
        qs = qs.filter(created_by=operator_user)
    return qs


def build_osv_report(project_ids, operator_user, date_from: date | None, date_to: date | None):
    """Qoldiq-aylanma vedomost (1C OSV): Boshlang'ich + Kirim - Chiqim = Oxirgi qoldiq."""
    buckets: dict[tuple[str, str, str], dict[str, Decimal]] = {}

    def _slot(proj_name: str, mat_name: str, unit: str) -> dict[str, Decimal]:
        key = (proj_name, mat_name, unit)
        return buckets.setdefault(
            key,
            {
                "open_qty": ZERO,
                "open_val": ZERO,
                "in_qty": ZERO,
                "in_val": ZERO,
                "out_qty": ZERO,
                "out_val": ZERO,
            },
        )

    def _add_flow(proj_name: str, mat_name: str, unit: str, d: date, qty: Decimal, val: Decimal, is_in: bool):
        if date_to and d > date_to:
            return
        s = _slot(proj_name, mat_name, unit)
        if date_from and d < date_from:
            s["open_qty"] += qty if is_in else -qty
            s["open_val"] += val if is_in else -val
        elif is_in:
            s["in_qty"] += qty
            s["in_val"] += val
        else:
            s["out_qty"] += qty
            s["out_val"] += val

    for row in _apply_scope(
        OpeningStock.objects.select_related("project", "material").only(
            "date", "quantity", "total_value_uzs", "project__name", "material__name", "material__unit"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ):
        _add_flow(row.project.name, row.material.name, row.material.unit, row.date, row.quantity, row.total_value_uzs, True)

    for row in _apply_scope(
        MaterialIncome.objects.select_related("project", "material").only(
            "date", "quantity", "total_price_uzs", "project__name", "material__name", "material__unit"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ):
        _add_flow(row.project.name, row.material.name, row.material.unit, row.date, row.quantity, row.total_price_uzs, True)

    for row in _apply_scope(
        MaterialExpense.objects.select_related("project", "material").only(
            "date", "quantity", "total_cost_uzs", "project__name", "material__name", "material__unit"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ):
        _add_flow(row.project.name, row.material.name, row.material.unit, row.date, row.quantity, row.total_cost_uzs, False)

    for row in _apply_scope(
        MaterialReturn.objects.select_related("project", "material").only(
            "date", "quantity", "total_uzs", "project__name", "material__name", "material__unit"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ):
        _add_flow(row.project.name, row.material.name, row.material.unit, row.date, row.quantity, row.total_uzs, False)

    for row in _apply_scope(
        InventoryAudit.objects.select_related("project", "material").only(
            "date", "difference_quantity", "difference_value_uzs", "project__name", "material__name", "material__unit"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ):
        if row.difference_quantity != 0:
            _add_flow(
                row.project.name,
                row.material.name,
                row.material.unit,
                row.date,
                abs(row.difference_quantity),
                abs(row.difference_value_uzs),
                row.difference_quantity > 0,
            )

    tr_base = (
        MaterialTransfer.objects.select_related("from_project", "to_project", "material")
        .filter(is_cancelled=False)
        .only(
            "date",
            "quantity",
            "unit_cost_snapshot",
            "from_project_id",
            "to_project_id",
            "from_project__name",
            "to_project__name",
            "material__name",
            "material__unit",
        )
    )
    if date_to is not None:
        tr_base = tr_base.filter(date__lte=date_to)
    if project_ids is not None:
        tr_base = tr_base.filter(Q(from_project_id__in=project_ids) | Q(to_project_id__in=project_ids))
    if operator_user is not None:
        tr_base = tr_base.filter(created_by=operator_user)
    for row in tr_base:
        val = quantize_money(row.quantity * row.unit_cost_snapshot)
        if project_ids is None or row.to_project_id in project_ids:
            _add_flow(row.to_project.name, row.material.name, row.material.unit, row.date, row.quantity, val, True)
        if project_ids is None or row.from_project_id in project_ids:
            _add_flow(row.from_project.name, row.material.name, row.material.unit, row.date, row.quantity, val, False)

    rows = []
    t_open_v = ZERO
    t_in_v = ZERO
    t_out_v = ZERO
    t_end_v = ZERO
    for idx, ((proj_name, mat_name, unit), s) in enumerate(sorted(buckets.items()), start=1):
        end_qty = s["open_qty"] + s["in_qty"] - s["out_qty"]
        end_val = quantize_money(s["open_val"] + s["in_val"] - s["out_val"])
        if s["open_qty"] == 0 and s["open_val"] == 0 and s["in_qty"] == 0 and s["out_qty"] == 0 and end_qty == 0:
            continue
        t_open_v += quantize_money(s["open_val"])
        t_in_v += quantize_money(s["in_val"])
        t_out_v += quantize_money(s["out_val"])
        t_end_v += end_val
        rows.append(
            [
                idx,
                proj_name,
                mat_name,
                unit,
                quantize_money(s["open_qty"]),
                quantize_money(s["open_val"]),
                quantize_money(s["in_qty"]),
                quantize_money(s["in_val"]),
                quantize_money(s["out_qty"]),
                quantize_money(s["out_val"]),
                quantize_money(end_qty),
                end_val,
            ]
        )

    period_lbl = f"{date_from.isoformat() if date_from else '...'} — {date_to.isoformat() if date_to else timezone.localdate().isoformat()}"
    title = f"Qoldiq-aylanma vedomost (OSV) — {period_lbl}"
    headers = [
        "#",
        "Loyiha",
        "Material",
        "Birlik",
        "Boshl. miqdor",
        "Boshl. summa (UZS)",
        "Kirim miqdor",
        "Kirim summa (UZS)",
        "Chiqim miqdor",
        "Chiqim summa (UZS)",
        "Oxirgi qoldiq",
        "Oxirgi summa (UZS)",
    ]
    total_row = ["JAMI", "", f"{len(rows)} ta pozitsiya", "", "", t_open_v, "", t_in_v, "", t_out_v, "", t_end_v]
    return title, f"osv_vedomost_{timezone.localdate().isoformat()}.xlsx", headers, rows, total_row, [5, 7, 9, 11]


def build_akt_sverki_report(
    project_ids,
    operator_user,
    date_from: date | None,
    date_to: date | None,
    supplier_id: int | None = None,
    brigade_id: int | None = None,
):
    """Solishtirma dalolatnoma (Akt sverki): Yetkazib beruvchi yoki Brigada bo'yicha hisob-kitob."""
    entries: list[tuple[date, int, str, str, Decimal, Decimal]] = []
    entity_label = "Barcha yetkazib beruvchilar"

    if brigade_id is not None:
        brig = Brigade.objects.filter(pk=brigade_id, is_cancelled=False).first()
        entity_label = f"Brigada: {brig.name}" if brig else f"Brigada #{brigade_id}"
        qs = _apply_scope(
            WorkerPayroll.objects.select_related("project").only(
                "id", "date", "work_description", "worker_or_brigade_name", "accrued_amount_uzs", "paid_amount_uzs", "project__name"
            ),
            project_ids,
            operator_user,
            date_to=date_to,
        ).filter(brigade_id=brigade_id)
        for row in qs:
            entries.append(
                (row.date, row.id, row.project.name, f"Ish haqi: {row.work_description or row.worker_or_brigade_name}", row.accrued_amount_uzs, row.paid_amount_uzs)
            )
    else:
        inc_qs = _apply_scope(
            MaterialIncome.objects.select_related("project", "supplier", "material").only(
                "id", "date", "quantity", "total_price_uzs", "project__name", "supplier__name", "material__name"
            ),
            project_ids,
            operator_user,
            date_to=date_to,
        )
        opn_qs = _apply_scope(
            OpeningSupplierDebt.objects.select_related("project", "supplier").only(
                "id", "date", "amount_uzs", "project__name", "supplier__name"
            ),
            project_ids,
            operator_user,
            date_to=date_to,
        )
        pay_qs = _apply_scope(
            SupplierPayment.objects.select_related("project", "supplier").only(
                "id", "date", "amount_uzs", "payment_method", "project__name", "supplier__name"
            ),
            project_ids,
            operator_user,
            date_to=date_to,
        )
        ret_qs = _apply_scope(
            MaterialReturn.objects.select_related("project", "supplier", "material").only(
                "id", "date", "quantity", "total_uzs", "project__name", "supplier__name", "material__name"
            ),
            project_ids,
            operator_user,
            date_to=date_to,
        ).filter(refund_method=ReturnRefundMethod.DEBT_REDUCTION)
        if supplier_id is not None:
            sup = Supplier.objects.filter(pk=supplier_id, is_cancelled=False).first()
            entity_label = sup.name if sup else f"Yetkazib beruvchi #{supplier_id}"
            inc_qs = inc_qs.filter(supplier_id=supplier_id)
            opn_qs = opn_qs.filter(supplier_id=supplier_id)
            pay_qs = pay_qs.filter(supplier_id=supplier_id)
            ret_qs = ret_qs.filter(supplier_id=supplier_id)

        for r in opn_qs:
            entries.append((r.date, r.id, r.project.name, f"{r.supplier.name} — Boshlang'ich qarz", r.amount_uzs, ZERO))
        for r in inc_qs:
            entries.append((r.date, r.id, r.project.name, f"{r.supplier.name} — Kirim: {r.material.name} ({r.quantity})", r.total_price_uzs, ZERO))
        for r in pay_qs:
            entries.append((r.date, r.id, r.project.name, f"{r.supplier.name} — To'lov ({'Naqd' if r.payment_method == PaymentMethod.CASH else 'Shot'})", ZERO, r.amount_uzs))
        for r in ret_qs:
            entries.append((r.date, r.id, r.project.name, f"{r.supplier.name} — Qaytarish: {r.material.name} ({r.quantity})", ZERO, r.total_uzs))

    entries.sort(key=lambda x: (x[0], x[1]))
    opening_bal = ZERO
    rows = []
    t_credit = ZERO
    t_debit = ZERO
    running = ZERO
    tx_idx = 0

    for d, _id, proj_name, desc, credit, debit in entries:
        if date_to and d > date_to:
            continue
        if date_from and d < date_from:
            opening_bal += credit - debit
            continue
        if running == ZERO and not rows and opening_bal != ZERO:
            running = opening_bal
            rows.append(["-", date_from.isoformat() if date_from else "-", "-", "Davr boshi qoldig'i (Saldo)", ZERO, ZERO, running])
        running += credit - debit
        t_credit += credit
        t_debit += debit
        tx_idx += 1
        rows.append([tx_idx, d.isoformat(), proj_name, desc, credit, debit, quantize_money(running)])

    if not rows and opening_bal != ZERO:
        running = opening_bal
        rows.append(["-", date_from.isoformat() if date_from else "-", "-", "Davr boshi qoldig'i (Saldo)", ZERO, ZERO, running])

    title = f"Solishtirma dalolatnoma (Akt sverki) — {entity_label}"
    headers = ["#", "Sana", "Loyiha", "Hujjat / Operatsiya", "Hisoblandi / Qarz (+)", "To'landi / Qaytarildi (-)", "Qoldiq qarz (UZS)"]
    total_row = ["JAMI", "", "", f"{entity_label} ({tx_idx} qator)", t_credit, t_debit, quantize_money(opening_bal + t_credit - t_debit)]
    return title, f"akt_sverki_{timezone.localdate().isoformat()}.xlsx", headers, rows, total_row, [4, 5, 6]


def build_kassa_kitobi_report(project_ids, operator_user, date_from: date | None, date_to: date | None, payment_method: str = ""):
    """Kassa kitobi (PKO / RKO): Naqd va shot pul kirimi-chiqimi xronologik registri."""
    entries: list[tuple[date, int, str, str, str, Decimal, Decimal]] = []

    def _pm_ok(pm: str) -> bool:
        return not payment_method or pm == payment_method

    def _pm_lbl(pm: str) -> str:
        return "Naqd" if pm == PaymentMethod.CASH else "Shotdan"

    pm_filter = {"payment_method": payment_method} if payment_method else {}

    for r in _apply_scope(
        ProjectRevenue.objects.select_related("project").only("id", "date", "payment_method", "payer_name", "amount_uzs", "project__name"),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"PKO: Pul yig'imi — {r.payer_name}", r.amount_uzs, ZERO))
    for r in _apply_scope(
        DebtorPayment.objects.select_related("project", "debtor").only(
            "id", "date", "payment_method", "amount_uzs", "project__name", "debtor__debtor_name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"PKO: Qarzdor to'lovi — {r.debtor.debtor_name}", r.amount_uzs, ZERO))
    for r in _apply_scope(
        DirectorCashFlow.objects.select_related("project").only(
            "id", "date", "payment_method", "direction", "director_name", "amount_uzs", "project__name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        if r.direction == DirectorCashDirection.RETURN:
            entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"PKO: Boshliq qaytardi — {r.director_name}", r.amount_uzs, ZERO))
        else:
            entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"RKO: Boshliq oldi — {r.director_name}", ZERO, r.amount_uzs))
    for r in _apply_scope(
        MaterialReturn.objects.select_related("project", "supplier").only(
            "id", "date", "refund_method", "total_uzs", "project__name", "supplier__name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ):
        if r.refund_method == ReturnRefundMethod.CASH_REFUND and _pm_ok(PaymentMethod.CASH):
            entries.append((r.date, r.id, r.project.name, "Naqd", f"PKO: Tovar qaytarish puli — {r.supplier.name}", r.total_uzs, ZERO))
        elif r.refund_method == ReturnRefundMethod.BANK_REFUND and _pm_ok(PaymentMethod.BANK_TRANSFER):
            entries.append((r.date, r.id, r.project.name, "Shotdan", f"PKO: Tovar qaytarish puli — {r.supplier.name}", r.total_uzs, ZERO))

    for r in _apply_scope(
        SupplierPayment.objects.select_related("project", "supplier").only(
            "id", "date", "payment_method", "amount_uzs", "project__name", "supplier__name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"RKO: Yetkazib beruvchiga to'lov — {r.supplier.name}", ZERO, r.amount_uzs))
    for r in _apply_scope(
        WorkerPayroll.objects.select_related("project").only(
            "id", "date", "payment_method", "worker_or_brigade_name", "paid_amount_uzs", "project__name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(paid_amount_uzs__gt=0, **pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"RKO: Ish haqi — {r.worker_or_brigade_name}", ZERO, r.paid_amount_uzs))
    for r in _apply_scope(
        ProjectExpense.objects.select_related("project").only(
            "id", "date", "payment_method", "title", "amount_uzs", "project__name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"RKO: Xarajat — {r.title}", ZERO, r.amount_uzs))
    for r in _apply_scope(
        HousePurchasePayment.objects.select_related("project", "house_purchase").only(
            "id", "date", "payment_method", "amount_uzs", "project__name", "house_purchase__owner_name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"RKO: Uy to'lovi — {r.house_purchase.owner_name}", ZERO, r.amount_uzs))
    for r in _apply_scope(
        ApartmentAllowance.objects.select_related("project").only(
            "id", "date", "payment_method", "recipient_name", "amount_uzs", "project__name"
        ),
        project_ids,
        operator_user,
        date_to=date_to,
    ).filter(**pm_filter):
        entries.append((r.date, r.id, r.project.name, _pm_lbl(r.payment_method), f"RKO: Kvartira puli — {r.recipient_name}", ZERO, r.amount_uzs))

    entries.sort(key=lambda x: (x[0], x[1]))
    opening_bal = ZERO
    running = ZERO
    rows = []
    t_in = ZERO
    t_out = ZERO
    tx_idx = 0
    open_pm_lbl = _pm_lbl(payment_method) if payment_method else "Barchasi"

    for d, _id, proj_name, pm_lbl, desc, pko, rko in entries:
        if date_to and d > date_to:
            continue
        if date_from and d < date_from:
            opening_bal += pko - rko
            continue
        if running == ZERO and not rows and opening_bal != ZERO:
            running = opening_bal
            rows.append(["-", date_from.isoformat() if date_from else "-", "-", open_pm_lbl, "Davr boshi kassa qoldig'i", ZERO, ZERO, running])
        running += pko - rko
        t_in += pko
        t_out += rko
        tx_idx += 1
        rows.append([tx_idx, d.isoformat(), proj_name, pm_lbl, desc, pko, rko, quantize_money(running)])

    if not rows and opening_bal != ZERO:
        rows.append(["-", date_from.isoformat() if date_from else "-", "-", open_pm_lbl, "Davr boshi kassa qoldig'i", ZERO, ZERO, opening_bal])

    title = "Kassa kitobi (PKO / RKO registri)"
    headers = ["#", "Sana", "Loyiha", "Usul", "Order / Izoh", "Kirim — PKO (UZS)", "Chiqim — RKO (UZS)", "Qoldiq (UZS)"]
    total_row = ["JAMI", "", "", f"{tx_idx} ta order", "", t_in, t_out, quantize_money(opening_bal + t_in - t_out)]
    return title, f"kassa_kitobi_{timezone.localdate().isoformat()}.xlsx", headers, rows, total_row, [5, 6, 7]
