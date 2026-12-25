from datetime import date
from decimal import Decimal
from django.db.models import Q, Sum
from django.db.models.functions import Coalesce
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
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ReturnRefundMethod,
    Supplier,
)

ZERO = Decimal("0.00")


def _apply_scope(
    qs,
    project_ids,
    operator_user,
    project_field="project",
    date_to: date | None = None,
    date_from: date | None = None,
):
    qs = qs.filter(is_cancelled=False)
    if date_from is not None:
        qs = qs.filter(date__gte=date_from)
    if date_to is not None:
        qs = qs.filter(date__lte=date_to)
    if project_ids is not None:
        qs = qs.filter(**{f"{project_field}_id__in": project_ids})
    if operator_user is not None:
        qs = qs.filter(created_by=operator_user)
    return qs


def _sum_field(qs, field: str) -> Decimal:
    return qs.aggregate(s=Coalesce(Sum(field), ZERO))["s"]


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

    def _add_grouped(model, qty_field: str, val_field: str, is_in: bool):
        qs = _apply_scope(model.objects, project_ids, operator_user, date_to=date_to)
        pre_q = Q(date__lt=date_from) if date_from else Q(pk__isnull=True)
        cur_q = Q(date__gte=date_from) if date_from else Q()
        for r in qs.values("project__name", "material__name", "material__unit").annotate(
            oq=Coalesce(Sum(qty_field, filter=pre_q), ZERO),
            ov=Coalesce(Sum(val_field, filter=pre_q), ZERO),
            cq=Coalesce(Sum(qty_field, filter=cur_q), ZERO),
            cv=Coalesce(Sum(val_field, filter=cur_q), ZERO),
        ):
            s = _slot(r["project__name"], r["material__name"], r["material__unit"])
            if is_in:
                s["open_qty"] += r["oq"]
                s["open_val"] += r["ov"]
                s["in_qty"] += r["cq"]
                s["in_val"] += r["cv"]
            else:
                s["open_qty"] -= r["oq"]
                s["open_val"] -= r["ov"]
                s["out_qty"] += r["cq"]
                s["out_val"] += r["cv"]

    _add_grouped(OpeningStock, "quantity", "total_value_uzs", True)
    _add_grouped(MaterialIncome, "quantity", "total_price_uzs", True)
    _add_grouped(MaterialExpense, "quantity", "total_cost_uzs", False)
    _add_grouped(MaterialReturn, "quantity", "total_uzs", False)

    aud_qs = _apply_scope(InventoryAudit.objects, project_ids, operator_user, date_to=date_to).exclude(difference_quantity=0)
    pre_q = Q(date__lt=date_from) if date_from else Q(pk__isnull=True)
    cur_q = Q(date__gte=date_from) if date_from else Q()
    for r in aud_qs.values("project__name", "material__name", "material__unit").annotate(
        open_in_q=Coalesce(Sum("difference_quantity", filter=pre_q & Q(difference_quantity__gt=0)), ZERO),
        open_in_v=Coalesce(Sum("difference_value_uzs", filter=pre_q & Q(difference_quantity__gt=0)), ZERO),
        open_out_q=Coalesce(Sum("difference_quantity", filter=pre_q & Q(difference_quantity__lt=0)), ZERO),
        open_out_v=Coalesce(Sum("difference_value_uzs", filter=pre_q & Q(difference_quantity__lt=0)), ZERO),
        cur_in_q=Coalesce(Sum("difference_quantity", filter=cur_q & Q(difference_quantity__gt=0)), ZERO),
        cur_in_v=Coalesce(Sum("difference_value_uzs", filter=cur_q & Q(difference_quantity__gt=0)), ZERO),
        cur_out_q=Coalesce(Sum("difference_quantity", filter=cur_q & Q(difference_quantity__lt=0)), ZERO),
        cur_out_v=Coalesce(Sum("difference_value_uzs", filter=cur_q & Q(difference_quantity__lt=0)), ZERO),
    ):
        s = _slot(r["project__name"], r["material__name"], r["material__unit"])
        s["open_qty"] += r["open_in_q"] + r["open_out_q"]
        s["open_val"] += r["open_in_v"] + r["open_out_v"]
        s["in_qty"] += r["cur_in_q"]
        s["in_val"] += r["cur_in_v"]
        s["out_qty"] += abs(r["cur_out_q"])
        s["out_val"] += abs(r["cur_out_v"])

    tr_base = MaterialTransfer.objects.filter(is_cancelled=False)
    if date_to is not None:
        tr_base = tr_base.filter(date__lte=date_to)
    if project_ids is not None:
        tr_base = tr_base.filter(Q(from_project_id__in=project_ids) | Q(to_project_id__in=project_ids))
    if operator_user is not None:
        tr_base = tr_base.filter(created_by=operator_user)

    def _add_tr_flow(proj_name: str, mat_name: str, unit: str, d: date, qty: Decimal, val: Decimal, is_in: bool):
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

    for (
        d,
        qty,
        ucs,
        from_id,
        to_id,
        from_name,
        to_name,
        mat_name,
        mat_unit,
    ) in tr_base.values_list(
        "date",
        "quantity",
        "unit_cost_snapshot",
        "from_project_id",
        "to_project_id",
        "from_project__name",
        "to_project__name",
        "material__name",
        "material__unit",
    ):
        val = quantize_money(qty * ucs)
        if project_ids is None or to_id in project_ids:
            _add_tr_flow(to_name, mat_name, mat_unit, d, qty, val, True)
        if project_ids is None or from_id in project_ids:
            _add_tr_flow(from_name, mat_name, mat_unit, d, qty, val, False)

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
        brig_qs = Brigade.objects.filter(pk=brigade_id, is_cancelled=False)
        if project_ids is not None:
            brig_qs = brig_qs.filter(Q(project_id__in=project_ids) | Q(project__isnull=True))
        brig = brig_qs.first()
        entity_label = f"Brigada: {brig.name}" if brig else f"Brigada #{brigade_id}"
        base_qs = _apply_scope(
            WorkerPayroll.objects, project_ids, operator_user, date_to=date_to
        ).filter(brigade_id=brigade_id)
        opening_bal = ZERO
        if date_from is not None:
            pre = base_qs.filter(date__lt=date_from).aggregate(
                acc=Coalesce(Sum("accrued_amount_uzs"), ZERO),
                paid=Coalesce(Sum("paid_amount_uzs"), ZERO),
            )
            opening_bal = pre["acc"] - pre["paid"]
            base_qs = base_qs.filter(date__gte=date_from)
        for rid, d, proj_name, wd, wb, acc, paid in base_qs.values_list(
            "id", "date", "project__name", "work_description", "worker_or_brigade_name", "accrued_amount_uzs", "paid_amount_uzs"
        ):
            entries.append((d, rid, proj_name, f"Ish haqi: {wd or wb}", acc, paid))
    else:
        inc_base = _apply_scope(MaterialIncome.objects, project_ids, operator_user, date_to=date_to)
        opn_base = _apply_scope(OpeningSupplierDebt.objects, project_ids, operator_user, date_to=date_to)
        pay_base = _apply_scope(SupplierPayment.objects, project_ids, operator_user, date_to=date_to)
        ret_base = _apply_scope(MaterialReturn.objects, project_ids, operator_user, date_to=date_to).filter(
            refund_method=ReturnRefundMethod.DEBT_REDUCTION
        )
        if supplier_id is not None:
            sup = Supplier.objects.filter(pk=supplier_id, is_cancelled=False).first()
            entity_label = sup.name if sup else f"Yetkazib beruvchi #{supplier_id}"
            inc_base = inc_base.filter(supplier_id=supplier_id)
            opn_base = opn_base.filter(supplier_id=supplier_id)
            pay_base = pay_base.filter(supplier_id=supplier_id)
            ret_base = ret_base.filter(supplier_id=supplier_id)

        opening_bal = ZERO
        if date_from is not None:
            opening_bal = (
                _sum_field(opn_base.filter(date__lt=date_from), "amount_uzs")
                + _sum_field(inc_base.filter(date__lt=date_from), "total_price_uzs")
                - _sum_field(pay_base.filter(date__lt=date_from), "amount_uzs")
                - _sum_field(ret_base.filter(date__lt=date_from), "total_uzs")
            )
            inc_base = inc_base.filter(date__gte=date_from)
            opn_base = opn_base.filter(date__gte=date_from)
            pay_base = pay_base.filter(date__gte=date_from)
            ret_base = ret_base.filter(date__gte=date_from)

        for rid, d, proj_name, sup_name, amt in opn_base.values_list(
            "id", "date", "project__name", "supplier__name", "amount_uzs"
        ):
            entries.append((d, rid, proj_name, f"{sup_name} — Boshlang'ich qarz", amt, ZERO))
        for rid, d, proj_name, sup_name, mat_name, qty, tot in inc_base.values_list(
            "id", "date", "project__name", "supplier__name", "material__name", "quantity", "total_price_uzs"
        ):
            entries.append((d, rid, proj_name, f"{sup_name} — Kirim: {mat_name} ({qty})", tot, ZERO))
        for rid, d, proj_name, sup_name, pm, amt in pay_base.values_list(
            "id", "date", "project__name", "supplier__name", "payment_method", "amount_uzs"
        ):
            entries.append((d, rid, proj_name, f"{sup_name} — To'lov ({'Naqd' if pm == PaymentMethod.CASH else 'Shot'})", ZERO, amt))
        for rid, d, proj_name, sup_name, mat_name, qty, tot in ret_base.values_list(
            "id", "date", "project__name", "supplier__name", "material__name", "quantity", "total_uzs"
        ):
            entries.append((d, rid, proj_name, f"{sup_name} — Qaytarish: {mat_name} ({qty})", ZERO, tot))

    entries.sort(key=lambda x: (x[0], x[1]))
    rows = []
    t_credit = ZERO
    t_debit = ZERO
    running = ZERO
    tx_idx = 0

    for d, _id, proj_name, desc, credit, debit in entries:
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

    def _pm_lbl(pm: str) -> str:
        return "Naqd" if pm == PaymentMethod.CASH else "Shotdan"

    pm_filter = {"payment_method": payment_method} if payment_method else {}
    ret_refund_filter = (
        {"refund_method": ReturnRefundMethod.CASH_REFUND}
        if payment_method == PaymentMethod.CASH
        else {"refund_method": ReturnRefundMethod.BANK_REFUND}
        if payment_method == PaymentMethod.BANK_TRANSFER
        else {"refund_method__in": [ReturnRefundMethod.CASH_REFUND, ReturnRefundMethod.BANK_REFUND]}
    )

    rev_qs = _apply_scope(ProjectRevenue.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)
    dp_qs = _apply_scope(DebtorPayment.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)
    dcf_qs = _apply_scope(DirectorCashFlow.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)
    ret_qs = _apply_scope(MaterialReturn.objects, project_ids, operator_user, date_to=date_to).filter(**ret_refund_filter)
    sp_qs = _apply_scope(SupplierPayment.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)
    wp_qs = _apply_scope(WorkerPayroll.objects, project_ids, operator_user, date_to=date_to).filter(
        paid_amount_uzs__gt=0, **pm_filter
    )
    pe_qs = _apply_scope(ProjectExpense.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)
    hp_qs = _apply_scope(HousePurchasePayment.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)
    aa_qs = _apply_scope(ApartmentAllowance.objects, project_ids, operator_user, date_to=date_to).filter(**pm_filter)

    opening_bal = ZERO
    if date_from is not None:
        pre_dcf = dcf_qs.filter(date__lt=date_from).aggregate(
            ret=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.RETURN)), ZERO),
            take=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.TAKE)), ZERO),
        )
        opening_bal = (
            _sum_field(rev_qs.filter(date__lt=date_from), "amount_uzs")
            + _sum_field(dp_qs.filter(date__lt=date_from), "amount_uzs")
            + pre_dcf["ret"]
            + _sum_field(ret_qs.filter(date__lt=date_from), "total_uzs")
            - pre_dcf["take"]
            - _sum_field(sp_qs.filter(date__lt=date_from), "amount_uzs")
            - _sum_field(wp_qs.filter(date__lt=date_from), "paid_amount_uzs")
            - _sum_field(pe_qs.filter(date__lt=date_from), "amount_uzs")
            - _sum_field(hp_qs.filter(date__lt=date_from), "amount_uzs")
            - _sum_field(aa_qs.filter(date__lt=date_from), "amount_uzs")
        )
        rev_qs = rev_qs.filter(date__gte=date_from)
        dp_qs = dp_qs.filter(date__gte=date_from)
        dcf_qs = dcf_qs.filter(date__gte=date_from)
        ret_qs = ret_qs.filter(date__gte=date_from)
        sp_qs = sp_qs.filter(date__gte=date_from)
        wp_qs = wp_qs.filter(date__gte=date_from)
        pe_qs = pe_qs.filter(date__gte=date_from)
        hp_qs = hp_qs.filter(date__gte=date_from)
        aa_qs = aa_qs.filter(date__gte=date_from)

    for rid, d, pm, payer, amt, proj_name in rev_qs.values_list("id", "date", "payment_method", "payer_name", "amount_uzs", "project__name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"PKO: Pul yig'imi — {payer}", amt, ZERO))
    for rid, d, pm, amt, proj_name, dname in dp_qs.values_list("id", "date", "payment_method", "amount_uzs", "project__name", "debtor__debtor_name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"PKO: Qarzdor to'lovi — {dname}", amt, ZERO))
    for rid, d, pm, direction, dname, amt, proj_name in dcf_qs.values_list("id", "date", "payment_method", "direction", "director_name", "amount_uzs", "project__name"):
        if direction == DirectorCashDirection.RETURN:
            entries.append((d, rid, proj_name, _pm_lbl(pm), f"PKO: Boshliq qaytardi — {dname}", amt, ZERO))
        else:
            entries.append((d, rid, proj_name, _pm_lbl(pm), f"RKO: Boshliq oldi — {dname}", ZERO, amt))
    for rid, d, rmethod, tot, proj_name, sname in ret_qs.values_list("id", "date", "refund_method", "total_uzs", "project__name", "supplier__name"):
        lbl = "Naqd" if rmethod == ReturnRefundMethod.CASH_REFUND else "Shotdan"
        entries.append((d, rid, proj_name, lbl, f"PKO: Tovar qaytarish puli — {sname}", tot, ZERO))

    for rid, d, pm, amt, proj_name, sname in sp_qs.values_list("id", "date", "payment_method", "amount_uzs", "project__name", "supplier__name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"RKO: Yetkazib beruvchiga to'lov — {sname}", ZERO, amt))
    for rid, d, pm, wname, paid, proj_name in wp_qs.values_list("id", "date", "payment_method", "worker_or_brigade_name", "paid_amount_uzs", "project__name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"RKO: Ish haqi — {wname}", ZERO, paid))
    for rid, d, pm, title_s, amt, proj_name in pe_qs.values_list("id", "date", "payment_method", "title", "amount_uzs", "project__name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"RKO: Xarajat — {title_s}", ZERO, amt))
    for rid, d, pm, amt, proj_name, oname in hp_qs.values_list("id", "date", "payment_method", "amount_uzs", "project__name", "house_purchase__owner_name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"RKO: Uy to'lovi — {oname}", ZERO, amt))
    for rid, d, pm, rname, amt, proj_name in aa_qs.values_list("id", "date", "payment_method", "recipient_name", "amount_uzs", "project__name"):
        entries.append((d, rid, proj_name, _pm_lbl(pm), f"RKO: Kvartira puli — {rname}", ZERO, amt))

    entries.sort(key=lambda x: (x[0], x[1]))
    running = ZERO
    rows = []
    t_in = ZERO
    t_out = ZERO
    tx_idx = 0
    open_pm_lbl = _pm_lbl(payment_method) if payment_method else "Barchasi"

    for d, _id, proj_name, pm_lbl, desc, pko, rko in entries:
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
