from datetime import date
from decimal import Decimal
import io
import os
import re
from xml.sax.saxutils import escape as xml_escape

from django.db.models import Q, Sum
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.reports.accounting_reports import (
    build_akt_sverki_report,
    build_kassa_kitobi_report,
    build_osv_report,
)

from apps.finance.models import (
    ApartmentAllowance,
    Debtor,
    DirectorCashFlow,
    HousePurchase,
    WorkerPayroll,
)
from apps.users.models import SystemSettings
from apps.finance.services import (
    _resolve_scope,
    get_daily_expenses,
    get_dashboard_summary,
    get_monthly_summary,
)
from apps.warehouse.models import MaterialCategory, MaterialIncome

THIN_GRAY = Side(border_style="thin", color="D1D5DB")
CELL_BORDER = Border(left=THIN_GRAY, right=THIN_GRAY, top=THIN_GRAY, bottom=THIN_GRAY)
HEADER_FILL = PatternFill(start_color="107C41", end_color="107C41", fill_type="solid")
HEADER_FONT = Font(color="FFFFFF", bold=True, size=10)
TOTAL_FILL = PatternFill(start_color="F3F4F6", end_color="F3F4F6", fill_type="solid")
TOTAL_FONT = Font(bold=True, size=10)


def _safe_excel_val(val):
    """Neutralize Excel formula injection on untrusted text strings (CWE-1236)."""
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, str) and val:
        stripped = val.lstrip()
        if val[0] in ("=", "+", "-", "@", "\t", "\r", "\n") or (stripped and stripped[0] in ("=", "+", "-", "@")):
            return f"'{val}"
    return val


def _fmt_num(val) -> str:
    try:
        return f"{Decimal(str(val)):,.2f}".replace(",", " ")
    except Exception:
        return str(val)


def _parse_iso_date(raw: str | None, field_name: str) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise ValidationError({field_name: "Sana formati YYYY-MM-DD bo'lishi kerak."})


def _period_label(date_from: date | None, date_to: date | None) -> str:
    if date_from and date_to:
        return date_from.isoformat() if date_from == date_to else f"{date_from.isoformat()} — {date_to.isoformat()}"
    if date_from:
        return f"{date_from.isoformat()} dan"
    if date_to:
        return f"{date_to.isoformat()} gacha"
    return ""


def _period_suffix(date_from: date | None, date_to: date | None, fallback: str = "") -> str:
    if date_from and date_to:
        return date_from.isoformat() if date_from == date_to else f"{date_from.isoformat()}_{date_to.isoformat()}"
    if date_from:
        return f"from_{date_from.isoformat()}"
    if date_to:
        return f"to_{date_to.isoformat()}"
    return fallback or timezone.localdate().isoformat()


def _build_report_rows(request, *, for_pdf: bool = False):
    report_type = request.query_params.get("report", "dashboard")
    project_raw = request.query_params.get("project")
    pid = int(project_raw) if project_raw and project_raw.isdigit() else None
    project_ids, operator_user = _resolve_scope(request.user, pid)

    category_code = request.query_params.get("category", "")
    target_date = _parse_iso_date(request.query_params.get("date"), "date") or timezone.localdate()
    date_from = _parse_iso_date(request.query_params.get("date_from"), "date_from")
    date_to = _parse_iso_date(request.query_params.get("date_to"), "date_to")
    raw_year = request.query_params.get("year")
    year = int(raw_year) if raw_year and raw_year.isdigit() else timezone.localdate().year

    if report_type == "material" and category_code:
        cat = MaterialCategory.objects.filter(code=category_code, is_cancelled=False).first()
        if not cat:
            raise ValidationError({"category": "Kategoriya topilmadi."})
        safe_code = re.sub(r"[^A-Za-z0-9_-]", "", cat.code)
        qs = (
            MaterialIncome.objects.select_related("project", "material__category", "supplier", "created_by")
            .filter(material__category=cat, is_cancelled=False)
            .annotate(
                linked_paid_uzs=Coalesce(
                    Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                    Decimal("0.00"),
                )
            )
            .order_by("-date", "-id")
        )
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        if date_from:
            qs = qs.filter(date__gte=date_from)
        if date_to:
            qs = qs.filter(date__lte=date_to)
        if for_pdf and qs.count() > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini (date_from/date_to) tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to)
        title = f"Material hisoboti: {cat.name}" + (f" ({p_lbl})" if p_lbl else "")
        headers = ["#", "Sana", "Loyiha", "Yetkazib beruvchi", "Material", "Miqdor", "Narx", "Jami (UZS)", "To'langan (UZS)", "Qarz (UZS)", "Holati"]
        rows = []
        t_qty = Decimal("0.00")
        t_sum = Decimal("0.00")
        t_paid = Decimal("0.00")
        for idx, inc in enumerate(qs.iterator(chunk_size=500), start=1):
            paid = inc.linked_paid_uzs
            debt = inc.total_price_uzs - paid
            t_qty += inc.quantity
            t_sum += inc.total_price_uzs
            t_paid += paid
            if inc.input_unit and inc.input_quantity is not None and inc.input_unit != inc.material.unit:
                qty_str = f"{inc.input_quantity:.2f} {inc.input_unit} ({inc.quantity:.2f} {inc.material.unit})"
                in_price = inc.input_unit_price if inc.input_unit_price is not None else inc.unit_price
                price_str = f"{in_price:.2f} {inc.currency}/{inc.input_unit}"
            else:
                qty_str = f"{inc.quantity:.2f} {inc.material.unit}"
                if inc.secondary_quantity and inc.material.secondary_unit:
                    qty_str += f" ({inc.secondary_quantity:.2f} {inc.material.secondary_unit})"
                price_str = f"{inc.unit_price:.2f} {inc.currency}"
            if inc.size_spec:
                qty_str += f" · {inc.size_spec}"
            rows.append(
                [
                    idx,
                    inc.date.isoformat(),
                    inc.project.name,
                    inc.supplier.name,
                    inc.material.name,
                    qty_str,
                    price_str,
                    inc.total_price_uzs,
                    paid,
                    debt,
                    "Faol",
                ]
            )
        total_row = ["JAMI", "", "", "", "", f"{t_qty:.2f}", "", t_sum, t_paid, t_sum - t_paid, ""]
        suffix = _period_suffix(date_from, date_to)
        return title, f"material_{safe_code}_{suffix}.xlsx", headers, rows, total_row, [7, 8, 9]

    if report_type == "daily":
        daily = get_daily_expenses(
            request.user, target_date, project_id=pid, date_from=date_from, date_to=date_to
        )
        if for_pdf and len(daily["items"]) > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Qisqaroq davr tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to) or daily["date"]
        is_single_day = (date_from == date_to and date_from is not None) or (not date_from and not date_to)
        title = f"Kunlik xarajatlar — {p_lbl}" if is_single_day else f"Xarajatlar hisoboti — {p_lbl}"
        headers = ["#", "Sana", "Loyiha", "Bo'lim", "Tavsif", "To'lov turi", "Summa (UZS)", "Kiritgan xodim"]
        rows = []
        for idx, item in enumerate(daily["items"], start=1):
            pm = "Naqd" if item["payment_method"] == "CASH" else "Shotdan"
            rows.append(
                [
                    idx,
                    item["date"],
                    item["project_name"],
                    item["source_label"],
                    item["title"],
                    pm,
                    Decimal(item["amount_uzs"]),
                    item["created_by_name"],
                ]
            )
        total_row = ["JAMI", "", "", "", "", "", Decimal(daily["totals"]["total_uzs"]), ""]
        suffix = _period_suffix(date_from, date_to, daily["date"])
        return title, f"xarajatlar_{suffix}.xlsx", headers, rows, total_row, [6]

    if report_type == "monthly":
        monthly = get_monthly_summary(request.user, year, project_id=pid)
        title = f"Oylik moliyaviy hisobot — {year}"
        headers = ["Oy", "Naqd xarajat (UZS)", "Shotdan xarajat (UZS)", "Jami xarajat (UZS)", "Jami tushum (UZS)", "Sof qoldiq (UZS)"]
        rows = [
            [
                m["month_name"],
                Decimal(m["cash_expense_uzs"]),
                Decimal(m["bank_expense_uzs"]),
                Decimal(m["total_expense_uzs"]),
                Decimal(m["total_revenue_uzs"]),
                Decimal(m["net_uzs"]),
            ]
            for m in monthly["months"]
        ]
        tot = monthly["totals"]
        total_row = [
            "JAMI",
            Decimal(tot["cash_expense_uzs"]),
            Decimal(tot["bank_expense_uzs"]),
            Decimal(tot["total_expense_uzs"]),
            Decimal(tot["total_revenue_uzs"]),
            Decimal(tot["net_uzs"]),
        ]
        return title, f"oylik_hisobot_{year}.xlsx", headers, rows, total_row, [1, 2, 3, 4, 5]

    if report_type == "houses":
        qs = (
            HousePurchase.objects.select_related("project", "created_by")
            .filter(is_cancelled=False)
            .annotate(
                paid_uzs_agg=Coalesce(
                    Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                    Decimal("0.00"),
                )
            )
            .order_by("-date", "-id")
        )
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        if date_from:
            qs = qs.filter(date__gte=date_from)
        if date_to:
            qs = qs.filter(date__lte=date_to)
        if for_pdf and qs.count() > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to)
        title = "Sotib olingan uylar hisoboti" + (f" ({p_lbl})" if p_lbl else "")
        headers = ["#", "Sana", "Loyiha", "Uy egasi", "Telefon", "Manzil / Kadastr", "Kelishilgan (UZS)", "To'langan (UZS)", "Qarz (UZS)"]
        rows = []
        t_agreed = Decimal("0.00")
        t_paid = Decimal("0.00")
        for idx, h in enumerate(qs.iterator(chunk_size=500), start=1):
            paid = h.paid_uzs_agg
            debt = h.agreed_price_uzs - paid
            t_agreed += h.agreed_price_uzs
            t_paid += paid
            addr = f"{h.house_address} ({h.cadastral_number})" if h.cadastral_number else h.house_address
            rows.append([idx, h.date.isoformat(), h.project.name, h.owner_name, h.owner_phone or "-", addr, h.agreed_price_uzs, paid, debt])
        total_row = ["JAMI", "", "", f"{len(rows)} ta uy", "", "", t_agreed, t_paid, t_agreed - t_paid]
        return title, f"sotib_olingan_uylar_{_period_suffix(date_from, date_to)}.xlsx", headers, rows, total_row, [6, 7, 8]

    if report_type == "allowances":
        qs = ApartmentAllowance.objects.select_related("project", "house_purchase", "created_by").filter(is_cancelled=False).order_by("-date", "-id")
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        if date_from:
            qs = qs.filter(date__gte=date_from)
        if date_to:
            qs = qs.filter(date__lte=date_to)
        if for_pdf and qs.count() > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to)
        title = "Odamlarga berilgan kvartira puli hisoboti" + (f" ({p_lbl})" if p_lbl else "")
        headers = ["#", "Sana", "Loyiha", "Oluvchi", "Telefon", "Qaysi oy", "To'lov turi", "Summa (UZS)", "Izoh"]
        rows = []
        t_sum = Decimal("0.00")
        for idx, a in enumerate(qs.iterator(chunk_size=500), start=1):
            t_sum += a.amount_uzs
            pm = "Naqd" if a.payment_method == "CASH" else "Shotdan"
            rows.append([idx, a.date.isoformat(), a.project.name, a.recipient_name, a.recipient_phone or "-", a.period_month or "-", pm, a.amount_uzs, a.notes or ""])
        total_row = ["JAMI", "", "", f"{len(rows)} ta to'lov", "", "", "", t_sum, ""]
        return title, f"kvartira_puli_{_period_suffix(date_from, date_to)}.xlsx", headers, rows, total_row, [7]

    if report_type == "director_cash":
        qs = DirectorCashFlow.objects.select_related("project", "created_by").filter(is_cancelled=False).order_by("-date", "-id")
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        if date_from:
            qs = qs.filter(date__gte=date_from)
        if date_to:
            qs = qs.filter(date__lte=date_to)
        if for_pdf and qs.count() > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to)
        title = "Boshliqlar kassa hisob-kitobi" + (f" ({p_lbl})" if p_lbl else "")
        headers = ["#", "Sana", "Loyiha", "Boshliq", "Amal", "To'lov turi", "Summa (UZS)", "Izoh"]
        rows = []
        t_taken = Decimal("0.00")
        t_ret = Decimal("0.00")
        for idx, d in enumerate(qs.iterator(chunk_size=500), start=1):
            if d.direction == "TAKE":
                t_taken += d.amount_uzs
                act = "Kassadan oldi"
            else:
                t_ret += d.amount_uzs
                act = "Kassaga qaytardi"
            pm = "Naqd" if d.payment_method == "CASH" else "Shotdan"
            rows.append([idx, d.date.isoformat(), d.project.name, d.director_name, act, pm, d.amount_uzs, d.notes or ""])
        total_row = ["QOLDIQ (Oldi - Qaytardi)", "", "", "", f"Oldi: {_fmt_num(t_taken)}", f"Qaytardi: {_fmt_num(t_ret)}", t_taken - t_ret, ""]
        return title, f"boshliqlar_kassa_{_period_suffix(date_from, date_to)}.xlsx", headers, rows, total_row, [6]

    if report_type == "debtors":
        qs = (
            Debtor.objects.select_related("project", "created_by")
            .filter(is_cancelled=False)
            .annotate(paid_uzs_agg=Coalesce(Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)), Decimal("0.00")))
            .order_by("-date", "-id")
        )
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        if date_from:
            qs = qs.filter(date__gte=date_from)
        if date_to:
            qs = qs.filter(date__lte=date_to)
        if for_pdf and qs.count() > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to)
        title = "Qarzdorlar (Bizga qarz) hisoboti" + (f" ({p_lbl})" if p_lbl else "")
        headers = ["#", "Sana", "Loyiha", "Qarzdor", "Telefon", "Sabab", "Jami qarz (UZS)", "To'langan (UZS)", "Qoldiq (UZS)"]
        rows = []
        t_tot = Decimal("0.00")
        t_paid = Decimal("0.00")
        for idx, d in enumerate(qs.iterator(chunk_size=500), start=1):
            paid = d.paid_uzs_agg
            rem = d.total_debt_uzs - paid
            t_tot += d.total_debt_uzs
            t_paid += paid
            rows.append([idx, d.date.isoformat(), d.project.name, d.debtor_name, d.phone or "-", d.reason or "-", d.total_debt_uzs, paid, rem])
        total_row = ["JAMI", "", "", f"{len(rows)} ta qarzdor", "", "", t_tot, t_paid, t_tot - t_paid]
        return title, f"qarzdorlar_{_period_suffix(date_from, date_to)}.xlsx", headers, rows, total_row, [6, 7, 8]

    if report_type == "payroll":
        qs = WorkerPayroll.objects.select_related("project", "created_by").filter(is_cancelled=False).order_by("-date", "-id")
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        if date_from:
            qs = qs.filter(date__gte=date_from)
        if date_to:
            qs = qs.filter(date__lte=date_to)
        pm_filter = request.query_params.get("payment_method", "").strip()
        if pm_filter in ("CASH", "BANK_TRANSFER"):
            qs = qs.filter(payment_method=pm_filter)
        brigade_raw = request.query_params.get("brigade", "").strip()
        if brigade_raw.isdigit():
            qs = qs.filter(brigade_id=int(brigade_raw))
        search_q = request.query_params.get("search", "").strip()
        if search_q:
            qs = qs.filter(
                Q(worker_or_brigade_name__icontains=search_q)
                | Q(work_description__icontains=search_q)
                | Q(notes__icontains=search_q)
            )
        if for_pdf and qs.count() > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini tanlang yoki Excel yuklab oling."}
            )
        p_lbl = _period_label(date_from, date_to)
        title = "Ishchilar haqi va brigada hisob-kitobi" + (f" ({p_lbl})" if p_lbl else "")
        headers = ["#", "Sana", "Loyiha", "Ishchi / Brigada", "Ish tavsifi", "To'lov turi", "Hisoblangan (UZS)", "Berilgan (UZS)", "Qarz (UZS)"]
        rows = []
        t_acc = Decimal("0.00")
        t_paid = Decimal("0.00")
        for idx, w in enumerate(qs.iterator(chunk_size=500), start=1):
            t_acc += w.accrued_amount_uzs
            t_paid += w.paid_amount_uzs
            pm = "Naqd" if w.payment_method == "CASH" else "Shotdan"
            rows.append([idx, w.date.isoformat(), w.project.name, w.worker_or_brigade_name, w.work_description or "-", pm, w.accrued_amount_uzs, w.paid_amount_uzs, w.accrued_amount_uzs - w.paid_amount_uzs])
        total_row = ["JAMI", "", "", f"{len(rows)} ta yozuv", "", "", t_acc, t_paid, t_acc - t_paid]
        return title, f"ishchilar_haqi_{_period_suffix(date_from, date_to)}.xlsx", headers, rows, total_row, [6, 7, 8]

    if report_type in ("osv", "akt_sverki", "kassa_kitobi"):
        if report_type == "osv":
            res = build_osv_report(project_ids, operator_user, date_from, date_to)
        elif report_type == "akt_sverki":
            sup_raw = request.query_params.get("supplier", "")
            brig_raw = request.query_params.get("brigade", "")
            sup_id = int(sup_raw) if sup_raw.isdigit() else None
            brig_id = int(brig_raw) if brig_raw.isdigit() else None
            res = build_akt_sverki_report(project_ids, operator_user, date_from, date_to, sup_id, brig_id)
        else:
            pm_filter = request.query_params.get("payment_method", "").strip()
            res = build_kassa_kitobi_report(project_ids, operator_user, date_from, date_to, pm_filter)
        if for_pdf and len(res[3]) > 500:
            raise ValidationError(
                {"detail": "PDF hisobot uchun 500 dan ortiq qator mavjud. Sana oralig'ini tanlang yoki Excel yuklab oling."}
            )
        return res

    # Default: Dashboard summary (all cards)
    summary = get_dashboard_summary(request.user, project_id=pid, date_from=date_from, date_to=date_to)
    p_lbl = _period_label(date_from, date_to) or summary["today_date"]
    title = f"Asosiy Panel Jamlanmasi — {p_lbl}"
    headers = ["#", "Bo'lim / Karta", "Miqdor / Qoldiq", "Berilgan / Xarajat (UZS)", "Qarz / Tushum (UZS)", "Qoldiq / Izoh (UZS)"]
    rows = []
    t_paid = Decimal("0.00")
    t_debt = Decimal("0.00")
    for idx, card in enumerate(summary["cards"], start=1):
        kind = card["kind"]
        if kind in ("material", "food"):
            qty = f"{card['total_quantity']} {card['unit_label']} (Qoldiq: {card['remaining_quantity']})"
            paid = Decimal(card["paid_uzs"])
            debt = Decimal(card["debt_uzs"])
            t_paid += paid
            t_debt += debt
            rows.append([idx, card["title"], qty, paid, debt, Decimal(card["total_cost_uzs"])])
        elif kind == "opening_expense":
            rows.append(
                [
                    idx,
                    card["title"],
                    "Ostatka + Keyingi",
                    Decimal(card["opening_uzs"]),
                    Decimal(card["subsequent_uzs"]),
                    Decimal(card["total_uzs"]),
                ]
            )
        elif kind == "extra_expense":
            val = Decimal(card["total_uzs"])
            t_paid += val
            rows.append([idx, card["title"], "-", val, Decimal("0.00"), val])
        elif kind == "payroll":
            paid = Decimal(card["paid_uzs"])
            debt = Decimal(card["debt_uzs"])
            t_paid += paid
            t_debt += debt
            rows.append([idx, card["title"], "-", paid, debt, Decimal(card["accrued_uzs"])])
        elif kind == "house_purchase":
            paid = Decimal(card["paid_uzs"])
            debt = Decimal(card["debt_uzs"])
            t_paid += paid
            t_debt += debt
            rows.append([idx, card["title"], f"{card['houses_count']} ta uy", paid, debt, Decimal(card["agreed_uzs"])])
        elif kind == "apartment_allowance":
            val = Decimal(card["total_uzs"])
            t_paid += val
            rows.append([idx, card["title"], f"{card['payments_count']} ta to'lov", val, Decimal("0.00"), val])
        elif kind == "director_cash":
            rows.append(
                [
                    idx,
                    card["title"],
                    "Kassaga nisbatan",
                    Decimal(card["taken_uzs"]),
                    Decimal(card["returned_uzs"]),
                    Decimal(card["held_uzs"]),
                ]
            )
        elif kind == "debtors":
            rows.append(
                [
                    idx,
                    card["title"],
                    "-",
                    Decimal(card["paid_uzs"]),
                    Decimal(card["remaining_uzs"]),
                    Decimal(card["total_uzs"]),
                ]
            )
        elif kind in ("finance_cash", "finance_bank"):
            continue
        elif kind == "finance_total":
            rows.append(
                [
                    idx,
                    card["title"],
                    "Shot + Naqd",
                    Decimal(card["total_expense_uzs"]),
                    Decimal(card["total_revenue_uzs"]),
                    Decimal(card["net_balance_uzs"]),
                ]
            )
        else:
            rows.append(
                [
                    idx,
                    card["title"],
                    "-",
                    Decimal(card["expense_uzs"]),
                    Decimal(card["revenue_uzs"]),
                    Decimal(card["balance_uzs"]),
                ]
            )
    total_row = ["JAMI (Materiallar+Ish+Xarajat)", "", "", t_paid, t_debt, ""]
    return title, f"asosiy_panel_{_period_suffix(date_from, date_to, summary['today_date'])}.xlsx", headers, rows, total_row, [3, 4, 5]


class ExcelExportView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "report_export"

    def get(self, request):
        title, filename, headers, rows, total_row, money_cols = _build_report_rows(request, for_pdf=False)
        company = SystemSettings.get_solo().company_name
        full_title = f"{company} — {title}" if company else title
        wb = Workbook()
        ws = wb.active
        ws.title = "Hisobot"

        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(headers))
        title_cell = ws.cell(row=1, column=1, value=_safe_excel_val(full_title))
        title_cell.font = Font(bold=True, size=13, color="107C41")

        for c_idx, h in enumerate(headers, start=1):
            cell = ws.cell(row=3, column=c_idx, value=h)
            cell.fill = HEADER_FILL
            cell.font = HEADER_FONT
            cell.border = CELL_BORDER
            cell.alignment = Alignment(horizontal="center", vertical="center")

        for r_idx, row in enumerate(rows, start=4):
            for c_idx, val in enumerate(row, start=1):
                cell = ws.cell(row=r_idx, column=c_idx, value=_safe_excel_val(val))
                cell.border = CELL_BORDER
                if (c_idx - 1) in money_cols:
                    cell.number_format = "#,##0.00"
                    cell.alignment = Alignment(horizontal="right")

        tot_r = len(rows) + 4
        for c_idx, val in enumerate(total_row, start=1):
            cell = ws.cell(row=tot_r, column=c_idx, value=_safe_excel_val(val))
            cell.fill = TOTAL_FILL
            cell.font = TOTAL_FONT
            cell.border = CELL_BORDER
            if (c_idx - 1) in money_cols and val != "":
                cell.number_format = "#,##0.00"
                cell.alignment = Alignment(horizontal="right")

        for c_idx in range(1, len(headers) + 1):
            ws.column_dimensions[get_column_letter(c_idx)].width = 20 if c_idx > 1 else 10

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        resp = HttpResponse(
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = f'attachment; filename="{filename}"'
        return resp


def _get_pdf_fonts() -> tuple[str, str]:
    reg_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    bold_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    if os.path.exists(reg_path):
        if "DejaVuSans" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("DejaVuSans", reg_path))
        if os.path.exists(bold_path) and "DejaVuSans-Bold" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("DejaVuSans-Bold", bold_path))
        bold_name = "DejaVuSans-Bold" if "DejaVuSans-Bold" in pdfmetrics.getRegisteredFontNames() else "DejaVuSans"
        return "DejaVuSans", bold_name
    return "Helvetica", "Helvetica-Bold"


class PdfExportView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "report_export"

    def get(self, request):
        title, filename, headers, rows, total_row, money_cols = _build_report_rows(request, for_pdf=True)
        company = SystemSettings.get_solo().company_name
        full_title = f"{company} — {title}" if company else title
        pdf_name = filename.replace(".xlsx", ".pdf")
        font_reg, font_bold = _get_pdf_fonts()
        buf = io.BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=20, rightMargin=20, topMargin=24, bottomMargin=24)
        styles = getSampleStyleSheet()
        title_style = ParagraphStyle("PdfTitle", parent=styles["Heading2"], fontName=font_bold)
        cell_style = ParagraphStyle("PdfCell", parent=styles["Normal"], fontName=font_reg, fontSize=8, leading=10)
        head_style = ParagraphStyle("PdfHead", parent=cell_style, fontName=font_bold, textColor=colors.white)
        elements = [Paragraph(f"<b>{xml_escape(full_title)}</b>", title_style), Spacer(1, 8)]

        def _cell(val, is_head=False):
            if isinstance(val, Decimal):
                return _fmt_num(val)
            txt = xml_escape(str(val))
            return Paragraph(txt, head_style if is_head else cell_style)

        tot_style = ParagraphStyle("PdfTotal", parent=cell_style, fontName=font_bold)
        formatted_rows = [[_cell(h, is_head=True) for h in headers]]
        for r in rows:
            formatted_rows.append([_cell(v) for v in r])
        formatted_rows.append(
            [_fmt_num(v) if isinstance(v, Decimal) else Paragraph(xml_escape(str(v)), tot_style) for v in total_row]
        )

        table = Table(formatted_rows, repeatRows=1)
        table_style = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#107C41")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, -1), font_reg),
            ("FONTNAME", (0, 0), (-1, 0), font_bold),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D1D5DB")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, colors.HexColor("#F9FAFB")]),
            ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#F3F4F6")),
            ("FONTNAME", (0, -1), (-1, -1), font_bold),
        ]
        for col_idx in money_cols:
            table_style.append(("ALIGN", (col_idx, 1), (col_idx, -1), "RIGHT"))
        table.setStyle(TableStyle(table_style))
        elements.append(table)
        doc.build(elements)

        buf.seek(0)
        resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="{pdf_name}"'
        return resp


class AccountingReportView(APIView):
    """JSON preview for 1C accounting reports (osv, akt_sverki, kassa_kitobi)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        report_type = request.query_params.get("report", "osv")
        if report_type not in ("osv", "akt_sverki", "kassa_kitobi"):
            raise ValidationError({"report": "Faqat osv, akt_sverki yoki kassa_kitobi ruxsat etilgan."})
        title, _, headers, rows, total_row, money_cols = _build_report_rows(request, for_pdf=False)
        fmt_rows = [
            [f"{v:.2f}" if isinstance(v, Decimal) else v for v in row]
            for row in rows
        ]
        fmt_total = [f"{v:.2f}" if isinstance(v, Decimal) else v for v in total_row]
        return Response(
            {
                "report": report_type,
                "title": title,
                "headers": headers,
                "rows": fmt_rows,
                "total_row": fmt_total,
                "money_cols": money_cols,
            }
        )
