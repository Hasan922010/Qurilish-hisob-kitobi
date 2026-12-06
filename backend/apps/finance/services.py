from datetime import date
from decimal import Decimal
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.db.models import Q, Sum
from django.db.models.functions import Coalesce, ExtractMonth
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.base import Currency, PaymentMethod, quantize_money, validate_cancel
from apps.finance.models import (
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.projects.models import ConstructionProject
from apps.realtime.broadcast import record_audit_and_broadcast, serialize_audit_log
from apps.realtime.models import AuditAction, AuditLog
from apps.users.models import UserRole
from apps.warehouse.models import (
    MaterialCategory,
    MaterialExpense,
    MaterialIncome,
    MaterialTransfer,
    ProjectStock,
)

ZERO = Decimal("0.00")

DASHBOARD_MATERIAL_LAYOUT = [
    ("BETON", "Beton kubi", "kub", ""),
    ("TEMIR", "Temir tonnasi", "tonna", ""),
    ("PLITA", "Plita donasi va razmeri", "dona", ""),
    ("GISHT", "G'isht moshini va donasi", "dona", "moshin"),
    ("SEMENT", "Sement tonna va xaltasi", "tonna", "xalta"),
    ("QUM", "Qum moshin soni", "moshin", "kub"),
    ("TAXTA", "Taxta soni", "dona", "m³"),
    ("APALAFKA", "Apalafka soni", "soni", "komplekt"),
    ("QOSHIMCHA_MAT", "Qo'shimcha (1)", "dona", ""),
    ("QOSHIMCHA_MAT_2", "Qo'shimcha (2)", "dona", ""),
    ("QURILISH_MAX", "Qurilish mahsulotlari", "dona", ""),
]

MONTH_NAMES_UZ = [
    "",
    "Yanvar",
    "Fevral",
    "Mart",
    "Aprel",
    "May",
    "Iyun",
    "Iyul",
    "Avgust",
    "Sentabr",
    "Oktabr",
    "Noyabr",
    "Dekabr",
]


def _sum(qs, field: str) -> Decimal:
    return qs.aggregate(total=Coalesce(Sum(field), ZERO))["total"]


@transaction.atomic
def create_supplier_payment(validated_data: dict, user) -> SupplierPayment:
    income = validated_data.get("material_income")
    if income is not None:
        if income.is_cancelled:
            raise ValidationError({"material_income": "Bekor qilingan kirimga to'lov bog'lab bo'lmaydi."})
        if income.project_id != validated_data["project"].id:
            raise ValidationError({"project": "To'lov loyihasi kirim loyihasi bilan mos emas."})
        if income.supplier_id != validated_data["supplier"].id:
            raise ValidationError({"supplier": "Yetkazib beruvchi kirim bilan mos emas."})
        validated_data["category"] = income.material.category

    payment = SupplierPayment.objects.create(**validated_data, created_by=user)
    method_label = "Naqd" if payment.payment_method == PaymentMethod.CASH else "Shotdan"
    summary = (
        f"To'lov ({method_label}) — {payment.project.name}: {payment.supplier.name} "
        f"[{payment.category.name}] — {payment.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="SupplierPayment",
        object_id=payment.id,
        project=payment.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return payment


@transaction.atomic
def create_worker_payroll(validated_data: dict, user) -> WorkerPayroll:
    currency = validated_data.get("currency", Currency.UZS)
    rate = Decimal("1.00") if currency == Currency.UZS else validated_data.get("exchange_rate", Decimal("1.00"))
    raw_accrued = Decimal(validated_data.get("accrued_amount_uzs", ZERO))
    raw_paid = Decimal(validated_data.get("paid_amount_uzs", ZERO))
    accrued = quantize_money(raw_accrued * rate)
    paid = quantize_money(raw_paid * rate)
    if accrued == ZERO and paid == ZERO:
        raise ValidationError({"detail": "Hisoblangan haq yoki berilgan pul 0 dan katta bo'lishi kerak."})

    validated_data["exchange_rate"] = quantize_money(rate)
    validated_data["accrued_amount_uzs"] = accrued
    validated_data["paid_amount_uzs"] = paid

    payroll = WorkerPayroll.objects.create(**validated_data, created_by=user)
    summary = (
        f"Ishchilar haqi — {payroll.project.name}: {payroll.worker_or_brigade_name} "
        f"(Hisob: {payroll.accrued_amount_uzs:,.2f}, Berildi: {payroll.paid_amount_uzs:,.2f} so'm)"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="WorkerPayroll",
        object_id=payroll.id,
        project=payroll.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return payroll


@transaction.atomic
def create_project_expense(validated_data: dict, user) -> ProjectExpense:
    expense = ProjectExpense.objects.create(**validated_data, created_by=user)
    method_label = "Naqd" if expense.payment_method == PaymentMethod.CASH else "Shotdan"
    summary = (
        f"Xarajat ({method_label}) — {expense.project.name}: {expense.title} — "
        f"{expense.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="ProjectExpense",
        object_id=expense.id,
        project=expense.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return expense


@transaction.atomic
def create_project_revenue(validated_data: dict, user) -> ProjectRevenue:
    revenue = ProjectRevenue.objects.create(**validated_data, created_by=user)
    method_label = "Naqd" if revenue.payment_method == PaymentMethod.CASH else "Shotdan"
    summary = (
        f"Pul yig'imi ({method_label}) — {revenue.project.name}: {revenue.payer_name} — "
        f"{revenue.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="ProjectRevenue",
        object_id=revenue.id,
        project=revenue.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return revenue


@transaction.atomic
def cancel_finance_record(obj, user, reason: str, model_label: str):
    obj = obj.__class__.objects.select_for_update().select_related("project").get(pk=obj.pk)
    clean = validate_cancel(obj, user, reason)
    obj.is_cancelled = True
    obj.cancelled_at = timezone.now()
    obj.cancelled_by = user
    obj.cancel_reason = clean
    obj.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    summary = f"BEKOR QILINDI ({model_label}) — {obj.project.name} (#{obj.id}). Sabab: {clean}"
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name=obj.__class__.__name__,
        object_id=obj.id,
        project=obj.project,
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    return obj


def _resolve_scope(user=None, project_id: int | None = None):
    """Returns (project_ids_or_none, operator_user_or_none)."""
    operator_user = None
    allowed_ids = None

    if user is not None:
        if user.role == UserRole.PROJECT_MANAGER:
            allowed_ids = list(user.assigned_projects.values_list("id", flat=True))
            if project_id is not None:
                if int(project_id) not in allowed_ids:
                    raise PermissionDenied("Sizda bu loyihani ko'rish huquqi yo'q.")
                allowed_ids = [int(project_id)]
        else:
            if project_id is not None:
                allowed_ids = [int(project_id)]
            if user.role == UserRole.OPERATOR:
                operator_user = user
    elif project_id is not None:
        allowed_ids = [int(project_id)]

    return allowed_ids, operator_user


def get_dashboard_cards(project_ids: list[int] | None = None, operator_user=None) -> list[dict]:
    incomes_qs = MaterialIncome.objects.filter(is_cancelled=False)
    transfers_in_qs = MaterialTransfer.objects.filter(is_cancelled=False)
    stocks_qs = ProjectStock.objects.all()
    payments_qs = SupplierPayment.objects.filter(is_cancelled=False)
    payroll_qs = WorkerPayroll.objects.filter(is_cancelled=False)
    expenses_qs = ProjectExpense.objects.filter(is_cancelled=False)
    revenues_qs = ProjectRevenue.objects.filter(is_cancelled=False)

    if project_ids is not None:
        incomes_qs = incomes_qs.filter(project_id__in=project_ids)
        transfers_in_qs = transfers_in_qs.filter(to_project_id__in=project_ids)
        stocks_qs = stocks_qs.filter(project_id__in=project_ids)
        payments_qs = payments_qs.filter(project_id__in=project_ids)
        payroll_qs = payroll_qs.filter(project_id__in=project_ids)
        expenses_qs = expenses_qs.filter(project_id__in=project_ids)
        revenues_qs = revenues_qs.filter(project_id__in=project_ids)

    if operator_user is not None:
        incomes_qs = incomes_qs.filter(created_by=operator_user)
        transfers_in_qs = transfers_in_qs.filter(created_by=operator_user)
        payments_qs = payments_qs.filter(created_by=operator_user)
        payroll_qs = payroll_qs.filter(created_by=operator_user)
        expenses_qs = expenses_qs.filter(created_by=operator_user)
        revenues_qs = revenues_qs.filter(created_by=operator_user)

    # Aggregate materials per category in minimal queries
    income_by_cat = {
        row["material__category__code"]: row
        for row in incomes_qs.values("material__category__code").annotate(
            qty=Coalesce(Sum("quantity"), ZERO),
            sec_qty=Coalesce(Sum("secondary_quantity"), ZERO),
            total_cost=Coalesce(Sum("total_price_uzs"), ZERO),
        )
    }
    transfer_in_by_cat = {}
    if project_ids is not None:
        transfer_in_by_cat = {
            row["material__category__code"]: row
            for row in transfers_in_qs.values("material__category__code").annotate(
                qty=Coalesce(Sum("quantity"), ZERO),
                sec_qty=Coalesce(Sum("secondary_quantity"), ZERO),
            )
        }
    stock_by_cat = {
        row["material__category__code"]: row
        for row in stocks_qs.values("material__category__code").annotate(
            rem_qty=Coalesce(Sum("quantity_remaining"), ZERO),
            rem_sec=Coalesce(Sum("secondary_remaining"), ZERO),
        )
    }
    paid_by_cat = {
        row["category__code"]: row["paid"]
        for row in payments_qs.values("category__code").annotate(paid=Coalesce(Sum("amount_uzs"), ZERO))
    }

    # Plita size specs summary (top 4 sizes)
    plita_sizes = list(
        incomes_qs.filter(material__category__code="PLITA")
        .exclude(size_spec="")
        .values("size_spec")
        .annotate(qty=Coalesce(Sum("quantity"), ZERO))
        .order_by("-qty")[:4]
    )
    plita_sizes_out = [{"size_spec": r["size_spec"], "quantity": f"{r['qty']:.2f}"} for r in plita_sizes]

    material_cards: dict[str, dict] = {}
    for code, title, unit_label, sec_unit_label in DASHBOARD_MATERIAL_LAYOUT:
        inc = income_by_cat.get(code, {})
        tr = transfer_in_by_cat.get(code, {})
        stk = stock_by_cat.get(code, {})
        total_qty = inc.get("qty", ZERO) + tr.get("qty", ZERO)
        total_sec = inc.get("sec_qty", ZERO) + tr.get("sec_qty", ZERO)
        total_cost = inc.get("total_cost", ZERO)
        paid = paid_by_cat.get(code, ZERO)
        debt = total_cost - paid
        material_cards[code] = {
            "code": code,
            "kind": "material",
            "title": title,
            "unit_label": unit_label,
            "secondary_unit_label": sec_unit_label,
            "total_quantity": f"{total_qty:.2f}",
            "secondary_quantity": f"{total_sec:.2f}",
            "remaining_quantity": f"{stk.get('rem_qty', ZERO):.2f}",
            "remaining_secondary": f"{stk.get('rem_sec', ZERO):.2f}",
            "total_cost_uzs": f"{total_cost:.2f}",
            "paid_uzs": f"{paid:.2f}",
            "debt_uzs": f"{debt:.2f}",
            "size_specs": plita_sizes_out if code == "PLITA" else [],
            "route": f"/materials/{code}",
        }

    # Extra expenses card
    extra_expense_total = _sum(expenses_qs, "amount_uzs")
    extra_card = {
        "code": "QOSHIMCHA_XARAJAT",
        "kind": "extra_expense",
        "title": "Qo'shimcha xarajatlar",
        "total_uzs": f"{extra_expense_total:.2f}",
        "route": "/daily-expenses",
    }

    # Worker payroll card
    payroll_agg = payroll_qs.aggregate(
        accrued=Coalesce(Sum("accrued_amount_uzs"), ZERO),
        paid=Coalesce(Sum("paid_amount_uzs"), ZERO),
    )
    payroll_debt = payroll_agg["accrued"] - payroll_agg["paid"]
    payroll_card = {
        "code": "ISHCHILAR_HAQI",
        "kind": "payroll",
        "title": "Ishchilar haqi",
        "accrued_uzs": f"{payroll_agg['accrued']:.2f}",
        "paid_uzs": f"{payroll_agg['paid']:.2f}",
        "debt_uzs": f"{payroll_debt:.2f}",
        "route": "/payroll",
    }

    # Cash & Bank financial summaries
    cash_expense = (
        _sum(payments_qs.filter(payment_method=PaymentMethod.CASH), "amount_uzs")
        + _sum(payroll_qs.filter(payment_method=PaymentMethod.CASH), "paid_amount_uzs")
        + _sum(expenses_qs.filter(payment_method=PaymentMethod.CASH), "amount_uzs")
    )
    cash_revenue = _sum(revenues_qs.filter(payment_method=PaymentMethod.CASH), "amount_uzs")
    cash_balance = cash_revenue - cash_expense

    bank_expense = (
        _sum(payments_qs.filter(payment_method=PaymentMethod.BANK_TRANSFER), "amount_uzs")
        + _sum(payroll_qs.filter(payment_method=PaymentMethod.BANK_TRANSFER), "paid_amount_uzs")
        + _sum(expenses_qs.filter(payment_method=PaymentMethod.BANK_TRANSFER), "amount_uzs")
    )
    bank_revenue = _sum(revenues_qs.filter(payment_method=PaymentMethod.BANK_TRANSFER), "amount_uzs")
    bank_balance = bank_revenue - bank_expense

    total_expense = cash_expense + bank_expense
    total_revenue = cash_revenue + bank_revenue
    net_balance = total_revenue - total_expense

    opshiy_card = {
        "code": "OPSHIY_SUMMA",
        "kind": "finance_total",
        "title": "Opshiy summa (Shot + Naqd)",
        "total_expense_uzs": f"{total_expense:.2f}",
        "total_revenue_uzs": f"{total_revenue:.2f}",
        "net_balance_uzs": f"{net_balance:.2f}",
        "route": "/monthly-charts",
    }
    cash_card = {
        "code": "NAQD_PUL",
        "kind": "finance_cash",
        "title": "Naqd puli",
        "expense_uzs": f"{cash_expense:.2f}",
        "revenue_uzs": f"{cash_revenue:.2f}",
        "balance_uzs": f"{cash_balance:.2f}",
        "route": "/daily-expenses",
    }
    bank_card = {
        "code": "SHOT_PUL",
        "kind": "finance_bank",
        "title": "Shotdan o'tkazilgan pul",
        "expense_uzs": f"{bank_expense:.2f}",
        "revenue_uzs": f"{bank_revenue:.2f}",
        "balance_uzs": f"{bank_balance:.2f}",
        "route": "/daily-expenses",
    }

    # Exact 4x4 grid ordering matching the wireframe table
    return [
        # Row 1
        material_cards["BETON"],
        material_cards["TEMIR"],
        material_cards["PLITA"],
        material_cards["GISHT"],
        # Row 2
        material_cards["SEMENT"],
        material_cards["QUM"],
        material_cards["TAXTA"],
        material_cards["APALAFKA"],
        # Row 3
        extra_card,
        material_cards["QOSHIMCHA_MAT"],
        material_cards["QOSHIMCHA_MAT_2"],
        material_cards["QURILISH_MAX"],
        # Row 4
        payroll_card,
        opshiy_card,
        cash_card,
        bank_card,
    ]


def get_dashboard_summary(user, project_id: int | None = None) -> dict:
    project_ids, operator_user = _resolve_scope(user, project_id)
    cards = get_dashboard_cards(project_ids=project_ids, operator_user=operator_user)

    today = timezone.localdate()
    daily = get_daily_expenses(user, today, project_id=project_id)

    # Project comparison table (5 grouped queries instead of 7 per project)
    projects_qs = ConstructionProject.objects.filter(is_cancelled=False)
    if project_ids is not None:
        projects_qs = projects_qs.filter(id__in=project_ids)
    projects_list = list(projects_qs)
    pids = [p.id for p in projects_list]

    def _grouped(model, field: str) -> dict[int, Decimal]:
        qs = model.objects.filter(project_id__in=pids, is_cancelled=False)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        return {
            r["project_id"]: r["s"]
            for r in qs.values("project_id").annotate(s=Coalesce(Sum(field), ZERO))
        }

    incomes_by_p = _grouped(MaterialIncome, "total_price_uzs")
    payments_by_p = _grouped(SupplierPayment, "amount_uzs")
    expenses_by_p = _grouped(ProjectExpense, "amount_uzs")
    revenues_by_p = _grouped(ProjectRevenue, "amount_uzs")
    wp_qs = WorkerPayroll.objects.filter(project_id__in=pids, is_cancelled=False)
    if operator_user is not None:
        wp_qs = wp_qs.filter(created_by=operator_user)
    payroll_by_p = {
        r["project_id"]: (r["acc"], r["paid"])
        for r in wp_qs.values("project_id").annotate(
            acc=Coalesce(Sum("accrued_amount_uzs"), ZERO),
            paid=Coalesce(Sum("paid_amount_uzs"), ZERO),
        )
    }

    comparison = []
    for proj in projects_list:
        mat_cost = incomes_by_p.get(proj.id, ZERO)
        mat_paid = payments_by_p.get(proj.id, ZERO)
        pay_accrued, pay_paid = payroll_by_p.get(proj.id, (ZERO, ZERO))
        ext_exp = expenses_by_p.get(proj.id, ZERO)
        tot_exp = mat_paid + pay_paid + ext_exp
        tot_rev = revenues_by_p.get(proj.id, ZERO)
        tot_debt = (mat_cost - mat_paid) + (pay_accrued - pay_paid)

        comparison.append(
            {
                "id": proj.id,
                "code": proj.code,
                "name": proj.name,
                "status": proj.status,
                "budget_limit": f"{proj.budget_limit:.2f}",
                "total_revenue_uzs": f"{tot_rev:.2f}",
                "total_expense_uzs": f"{tot_exp:.2f}",
                "total_debt_uzs": f"{tot_debt:.2f}",
                "net_balance_uzs": f"{(tot_rev - tot_exp):.2f}",
            }
        )

    feed_qs = AuditLog.objects.select_related("user", "project").all()
    if project_ids is not None:
        feed_qs = feed_qs.filter(project_id__in=project_ids)
    if operator_user is not None:
        feed_qs = feed_qs.filter(user=operator_user)
    recent_feed = [serialize_audit_log(log) for log in feed_qs[:15]]

    return {
        "cards": cards,
        "today_date": today.isoformat(),
        "today_expense_uzs": daily["totals"]["total_uzs"],
        "project_comparison": comparison,
        "recent_feed": recent_feed,
    }


def get_category_summary(user, category_code: str, project_id: int | None = None) -> dict:
    project_ids, operator_user = _resolve_scope(user, project_id)
    cat = MaterialCategory.objects.filter(code=category_code).first()
    if not cat:
        raise ValidationError({"category_code": "Kategoriya topilmadi."})

    incomes_qs = MaterialIncome.objects.filter(is_cancelled=False, material__category=cat)
    expenses_qs = MaterialExpense.objects.filter(is_cancelled=False, material__category=cat)
    transfers_in_qs = MaterialTransfer.objects.filter(is_cancelled=False, material__category=cat)
    transfers_out_qs = MaterialTransfer.objects.filter(is_cancelled=False, material__category=cat)
    stocks_qs = ProjectStock.objects.filter(material__category=cat)
    payments_qs = SupplierPayment.objects.filter(is_cancelled=False, category=cat)

    if project_ids is not None:
        incomes_qs = incomes_qs.filter(project_id__in=project_ids)
        expenses_qs = expenses_qs.filter(project_id__in=project_ids)
        transfers_in_qs = transfers_in_qs.filter(to_project_id__in=project_ids)
        transfers_out_qs = transfers_out_qs.filter(from_project_id__in=project_ids)
        stocks_qs = stocks_qs.filter(project_id__in=project_ids)
        payments_qs = payments_qs.filter(project_id__in=project_ids)

    if operator_user is not None:
        incomes_qs = incomes_qs.filter(created_by=operator_user)
        expenses_qs = expenses_qs.filter(created_by=operator_user)
        transfers_in_qs = transfers_in_qs.filter(created_by=operator_user)
        transfers_out_qs = transfers_out_qs.filter(created_by=operator_user)
        payments_qs = payments_qs.filter(created_by=operator_user)

    inc_qty = _sum(incomes_qs, "quantity") + (_sum(transfers_in_qs, "quantity") if project_ids is not None else ZERO)
    inc_sec = _sum(incomes_qs, "secondary_quantity") + (
        _sum(transfers_in_qs, "secondary_quantity") if project_ids is not None else ZERO
    )
    used_qty = _sum(expenses_qs, "quantity") + (
        _sum(transfers_out_qs, "quantity") if project_ids is not None else ZERO
    )
    rem_qty = _sum(stocks_qs, "quantity_remaining")
    rem_sec = _sum(stocks_qs, "secondary_remaining")
    total_cost = _sum(incomes_qs, "total_price_uzs")
    paid = _sum(payments_qs, "amount_uzs")

    return {
        "category": {
            "id": cat.id,
            "code": cat.code,
            "name": cat.name,
            "unit_label": cat.unit_label,
            "secondary_unit_label": cat.secondary_unit_label,
        },
        "brought_quantity": f"{inc_qty:.2f}",
        "brought_secondary": f"{inc_sec:.2f}",
        "used_quantity": f"{used_qty:.2f}",
        "remaining_quantity": f"{rem_qty:.2f}",
        "remaining_secondary": f"{rem_sec:.2f}",
        "total_cost_uzs": f"{total_cost:.2f}",
        "paid_uzs": f"{paid:.2f}",
        "debt_uzs": f"{(total_cost - paid):.2f}",
    }


def get_daily_expenses(user, target_date: date, project_id: int | None = None) -> dict:
    project_ids, operator_user = _resolve_scope(user, project_id)

    payments_qs = SupplierPayment.objects.select_related("project", "supplier", "category", "created_by").filter(
        is_cancelled=False, date=target_date
    )
    payroll_qs = WorkerPayroll.objects.select_related("project", "created_by").filter(
        is_cancelled=False, date=target_date, paid_amount_uzs__gt=ZERO
    )
    expenses_qs = ProjectExpense.objects.select_related("project", "created_by").filter(
        is_cancelled=False, date=target_date
    )

    if project_ids is not None:
        payments_qs = payments_qs.filter(project_id__in=project_ids)
        payroll_qs = payroll_qs.filter(project_id__in=project_ids)
        expenses_qs = expenses_qs.filter(project_id__in=project_ids)
    if operator_user is not None:
        payments_qs = payments_qs.filter(created_by=operator_user)
        payroll_qs = payroll_qs.filter(created_by=operator_user)
        expenses_qs = expenses_qs.filter(created_by=operator_user)

    items = []
    cash_total = ZERO
    bank_total = ZERO

    for p in payments_qs:
        if p.payment_method == PaymentMethod.CASH:
            cash_total += p.amount_uzs
        else:
            bank_total += p.amount_uzs
        items.append(
            {
                "id": f"sp-{p.id}",
                "raw_id": p.id,
                "source_type": "SUPPLIER_PAYMENT",
                "source_label": f"Material to'lovi ({p.category.name})",
                "project_id": p.project_id,
                "project_name": p.project.name,
                "title": p.supplier.name,
                "notes": p.notes,
                "payment_method": p.payment_method,
                "amount_uzs": f"{p.amount_uzs:.2f}",
                "date": p.date.isoformat(),
                "created_at": p.created_at.isoformat(),
                "created_by_name": (p.created_by.full_name or p.created_by.username) if p.created_by else "",
            }
        )

    for w in payroll_qs:
        if w.payment_method == PaymentMethod.CASH:
            cash_total += w.paid_amount_uzs
        else:
            bank_total += w.paid_amount_uzs
        items.append(
            {
                "id": f"wp-{w.id}",
                "raw_id": w.id,
                "source_type": "WORKER_PAYROLL",
                "source_label": "Ishchilar haqi",
                "project_id": w.project_id,
                "project_name": w.project.name,
                "title": f"{w.worker_or_brigade_name} ({w.work_description})" if w.work_description else w.worker_or_brigade_name,
                "notes": w.notes,
                "payment_method": w.payment_method,
                "amount_uzs": f"{w.paid_amount_uzs:.2f}",
                "date": w.date.isoformat(),
                "created_at": w.created_at.isoformat(),
                "created_by_name": (w.created_by.full_name or w.created_by.username) if w.created_by else "",
            }
        )

    for e in expenses_qs:
        if e.payment_method == PaymentMethod.CASH:
            cash_total += e.amount_uzs
        else:
            bank_total += e.amount_uzs
        items.append(
            {
                "id": f"pe-{e.id}",
                "raw_id": e.id,
                "source_type": "PROJECT_EXPENSE",
                "source_label": e.get_category_display(),
                "project_id": e.project_id,
                "project_name": e.project.name,
                "title": e.title,
                "notes": e.notes,
                "payment_method": e.payment_method,
                "amount_uzs": f"{e.amount_uzs:.2f}",
                "date": e.date.isoformat(),
                "created_at": e.created_at.isoformat(),
                "created_by_name": (e.created_by.full_name or e.created_by.username) if e.created_by else "",
            }
        )

    items.sort(key=lambda x: (x["created_at"], x["raw_id"]), reverse=True)
    return {
        "date": target_date.isoformat(),
        "items": items,
        "totals": {
            "cash_uzs": f"{cash_total:.2f}",
            "bank_uzs": f"{bank_total:.2f}",
            "total_uzs": f"{(cash_total + bank_total):.2f}",
        },
    }


def get_monthly_summary(user, year: int, project_id: int | None = None) -> dict:
    project_ids, operator_user = _resolve_scope(user, project_id)

    def _base(model):
        qs = model.objects.filter(is_cancelled=False, date__year=year)
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        return qs

    def _by_month(qs, field: str, extra_filter: dict | None = None) -> dict[int, Decimal]:
        if extra_filter:
            qs = qs.filter(**extra_filter)
        return {
            r["m"]: r["s"]
            for r in qs.annotate(m=ExtractMonth("date")).values("m").annotate(s=Coalesce(Sum(field), ZERO))
        }

    sp = _base(SupplierPayment)
    wp = _base(WorkerPayroll)
    pe = _base(ProjectExpense)
    pr = _base(ProjectRevenue)

    sp_cash = _by_month(sp, "amount_uzs", {"payment_method": PaymentMethod.CASH})
    sp_bank = _by_month(sp, "amount_uzs", {"payment_method": PaymentMethod.BANK_TRANSFER})
    wp_cash = _by_month(wp, "paid_amount_uzs", {"payment_method": PaymentMethod.CASH})
    wp_bank = _by_month(wp, "paid_amount_uzs", {"payment_method": PaymentMethod.BANK_TRANSFER})
    pe_cash = _by_month(pe, "amount_uzs", {"payment_method": PaymentMethod.CASH})
    pe_bank = _by_month(pe, "amount_uzs", {"payment_method": PaymentMethod.BANK_TRANSFER})
    rev_cash = _by_month(pr, "amount_uzs", {"payment_method": PaymentMethod.CASH})
    rev_bank = _by_month(pr, "amount_uzs", {"payment_method": PaymentMethod.BANK_TRANSFER})

    months = []
    tot_cash_exp = tot_bank_exp = tot_rev_cash = tot_rev_bank = ZERO
    for m in range(1, 13):
        c_exp = sp_cash.get(m, ZERO) + wp_cash.get(m, ZERO) + pe_cash.get(m, ZERO)
        b_exp = sp_bank.get(m, ZERO) + wp_bank.get(m, ZERO) + pe_bank.get(m, ZERO)
        t_exp = c_exp + b_exp
        r_c = rev_cash.get(m, ZERO)
        r_b = rev_bank.get(m, ZERO)
        t_rev = r_c + r_b
        tot_cash_exp += c_exp
        tot_bank_exp += b_exp
        tot_rev_cash += r_c
        tot_rev_bank += r_b
        months.append(
            {
                "month": m,
                "month_name": MONTH_NAMES_UZ[m],
                "cash_expense_uzs": f"{c_exp:.2f}",
                "bank_expense_uzs": f"{b_exp:.2f}",
                "total_expense_uzs": f"{t_exp:.2f}",
                "cash_revenue_uzs": f"{r_c:.2f}",
                "bank_revenue_uzs": f"{r_b:.2f}",
                "total_revenue_uzs": f"{t_rev:.2f}",
                "net_uzs": f"{(t_rev - t_exp):.2f}",
            }
        )

    tot_exp = tot_cash_exp + tot_bank_exp
    tot_rev = tot_rev_cash + tot_rev_bank
    return {
        "year": year,
        "months": months,
        "totals": {
            "cash_expense_uzs": f"{tot_cash_exp:.2f}",
            "bank_expense_uzs": f"{tot_bank_exp:.2f}",
            "total_expense_uzs": f"{tot_exp:.2f}",
            "cash_revenue_uzs": f"{tot_rev_cash:.2f}",
            "bank_revenue_uzs": f"{tot_rev_bank:.2f}",
            "total_revenue_uzs": f"{tot_rev:.2f}",
            "net_uzs": f"{(tot_rev - tot_exp):.2f}",
        },
    }
