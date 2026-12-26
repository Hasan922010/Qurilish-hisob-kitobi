from datetime import date
from decimal import Decimal
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce, ExtractMonth
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.base import Currency, PaymentMethod, quantize_money, validate_cancel, validate_period_open
from apps.finance.models import (
    ApartmentAllowance,
    Brigade,
    Debtor,
    DebtorPayment,
    DirectorCashDirection,
    DirectorCashFlow,
    ExpenseCategory,
    ExpenseType,
    HousePurchase,
    HousePurchasePayment,
    OpeningSupplierDebt,
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.projects.models import ConstructionProject
from apps.realtime.broadcast import record_audit_and_broadcast, serialize_audit_log
from apps.realtime.models import AuditAction, AuditLog
from apps.users.models import UserRole
from apps.warehouse.calculator import extract_plita_length_m
from apps.warehouse.models import (
    Material,
    MaterialCategory,
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ProjectStock,
    ReturnRefundMethod,
)

ZERO = Decimal("0.00")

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


def _sum_cash_bank(qs, field: str) -> tuple[Decimal, Decimal]:
    agg = qs.aggregate(
        cash=Coalesce(Sum(field, filter=Q(payment_method=PaymentMethod.CASH)), ZERO),
        bank=Coalesce(Sum(field, filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), ZERO),
    )
    return agg["cash"], agg["bank"]


def _calc_uzs_amount(validated_data: dict) -> Decimal:
    currency = validated_data.get("currency", Currency.UZS)
    rate = Decimal("1.00") if currency == Currency.UZS else validated_data.get("exchange_rate", Decimal("1.00"))
    return quantize_money(Decimal(validated_data["amount"]) * Decimal(rate))


@transaction.atomic
def create_supplier_payment(validated_data: dict, user) -> SupplierPayment:
    validate_period_open(validated_data.get("date"))
    income = validated_data.get("material_income")
    if income is not None:
        income = (
            MaterialIncome.objects.select_for_update()
            .select_related("project", "supplier", "material__category")
            .get(pk=income.pk)
        )
        if income.is_cancelled:
            raise ValidationError({"material_income": "Bekor qilingan kirimga to'lov bog'lab bo'lmaydi."})
        if user.role == UserRole.OPERATOR and income.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan kirimga to'lov kirita oladi.")
        if income.project_id != validated_data["project"].id:
            raise ValidationError({"project": "To'lov loyihasi kirim loyihasi bilan mos emas."})
        if income.supplier_id != validated_data["supplier"].id:
            raise ValidationError({"supplier": "Yetkazib beruvchi kirim bilan mos emas."})
        already_paid = _sum(income.payments.filter(is_cancelled=False), "amount_uzs")
        new_uzs = _calc_uzs_amount(validated_data)
        if already_paid + new_uzs > income.total_price_uzs:
            rem = max(ZERO, income.total_price_uzs - already_paid)
            raise ValidationError(
                {"amount": f"To'lov kirim qarzidan oshib ketdi. Qolgan qarz: {rem:,.2f} so'm."}
            )
        validated_data["material_income"] = income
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
    validate_period_open(validated_data.get("date"))
    brigade = validated_data.get("brigade")
    project = validated_data.get("project")
    if brigade is not None and project is not None and brigade.project_id != project.id:
        raise ValidationError({"brigade": "Tanlangan brigada boshqa loyihaga tegishli."})
    if brigade is not None and not (validated_data.get("worker_or_brigade_name") or "").strip():
        validated_data["worker_or_brigade_name"] = brigade.name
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
    validate_period_open(validated_data.get("date"))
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
    validate_period_open(validated_data.get("date"))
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
def create_house_purchase(validated_data: dict, user) -> HousePurchase:
    validate_period_open(validated_data.get("date"))
    paid_amount = quantize_money(Decimal(validated_data.pop("paid_amount_uzs", ZERO) or ZERO))
    payment_method = validated_data.pop("payment_method", PaymentMethod.CASH)
    if paid_amount < ZERO:
        raise ValidationError({"paid_amount_uzs": "To'langan summa 0 dan kichik bo'lmasligi kerak."})

    house = HousePurchase.objects.create(**validated_data, created_by=user)
    if paid_amount > house.agreed_price_uzs:
        raise ValidationError(
            {"paid_amount_uzs": f"Boshlang'ich to'lov kelishilgan narxdan ({house.agreed_price_uzs:,.2f} so'm) oshmasligi kerak."}
        )

    if paid_amount > ZERO:
        HousePurchasePayment.objects.create(
            project=house.project,
            house_purchase=house,
            amount=paid_amount,
            currency=Currency.UZS,
            exchange_rate=Decimal("1.00"),
            payment_method=payment_method,
            date=house.date,
            notes="Dastlabki to'lov",
            created_by=user,
        )

    summary = (
        f"Sotib olingan uy — {house.project.name}: {house.owner_name} ({house.house_address}) — "
        f"Kelishuv: {house.agreed_price_uzs:,.2f}, To'landi: {paid_amount:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="HousePurchase",
        object_id=house.id,
        project=house.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return house


@transaction.atomic
def create_house_purchase_payment(validated_data: dict, user) -> HousePurchasePayment:
    validate_period_open(validated_data.get("date"))
    house = HousePurchase.objects.select_for_update().select_related("project").get(
        pk=validated_data["house_purchase"].pk
    )
    if house.is_cancelled:
        raise ValidationError({"house_purchase": "Bekor qilingan uy kelishuviga to'lov kiritib bo'lmaydi."})
    if user.role == UserRole.OPERATOR and house.created_by_id != user.id:
        raise PermissionDenied("Operator faqat o'zi kiritgan uy kelishuviga to'lov kirita oladi.")

    already_paid = _sum(house.payments.filter(is_cancelled=False), "amount_uzs")
    new_uzs = _calc_uzs_amount(validated_data)
    if already_paid + new_uzs > house.agreed_price_uzs:
        rem = max(ZERO, house.agreed_price_uzs - already_paid)
        raise ValidationError(
            {"amount": f"Uy to'lovi kelishilgan summadan oshib ketdi. Qolgan qarz: {rem:,.2f} so'm."}
        )

    validated_data["project"] = house.project
    validated_data["house_purchase"] = house
    payment = HousePurchasePayment.objects.create(**validated_data, created_by=user)

    method_label = "Naqd" if payment.payment_method == PaymentMethod.CASH else "Shotdan"
    summary = (
        f"Uy to'lovi ({method_label}) — {house.project.name}: {house.owner_name} "
        f"({house.house_address}) — {payment.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="HousePurchasePayment",
        object_id=payment.id,
        project=house.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return payment


@transaction.atomic
def cancel_house_purchase(house: HousePurchase, user, reason: str) -> HousePurchase:
    house = HousePurchase.objects.select_for_update().select_related("project").get(pk=house.pk)
    clean = validate_cancel(house, user, reason)
    now = timezone.now()

    house.is_cancelled = True
    house.cancelled_at = now
    house.cancelled_by = user
    house.cancel_reason = clean
    house.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    HousePurchasePayment.objects.filter(house_purchase=house, is_cancelled=False).update(
        is_cancelled=True,
        cancelled_at=now,
        cancelled_by=user,
        cancel_reason=f"Uy kelishuvi bekor qilingani sababli: {clean}",
    )

    summary = f"BEKOR QILINDI (Sotib olingan uy) — {house.project.name}: {house.owner_name} (#{house.id}). Sabab: {clean}"
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="HousePurchase",
        object_id=house.id,
        project=house.project,
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    from apps.warehouse.document_service import sync_group_after_child_cancel

    sync_group_after_child_cancel(house, user, clean)
    return house


@transaction.atomic
def create_apartment_allowance(validated_data: dict, user) -> ApartmentAllowance:
    validate_period_open(validated_data.get("date"))
    house = validated_data.get("house_purchase")
    if house is not None:
        house = HousePurchase.objects.select_for_update().select_related("project").get(pk=house.pk)
        if house.is_cancelled:
            raise ValidationError({"house_purchase": "Bekor qilingan uy yozuvini bog'lab bo'lmaydi."})
        if user.role == UserRole.OPERATOR and house.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan uy kelishuviga kvartira puli bog'lay oladi.")
        if house.project_id != validated_data["project"].id:
            raise ValidationError({"house_purchase": "Tanlangan uy ushbu loyihaga tegishli emas."})
        if not validated_data.get("recipient_name"):
            validated_data["recipient_name"] = house.owner_name
        if not validated_data.get("recipient_phone") and house.owner_phone:
            validated_data["recipient_phone"] = house.owner_phone

    if not validated_data.get("recipient_name"):
        raise ValidationError({"recipient_name": "Oluvchi F.I.Sh kiritilishi shart."})

    allowance = ApartmentAllowance.objects.create(**validated_data, created_by=user)
    method_label = "Naqd" if allowance.payment_method == PaymentMethod.CASH else "Shotdan"
    period_part = f" [{allowance.period_month}]" if allowance.period_month else ""
    summary = (
        f"Kvartira puli ({method_label}) — {allowance.project.name}: "
        f"{allowance.recipient_name}{period_part} — {allowance.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="ApartmentAllowance",
        object_id=allowance.id,
        project=allowance.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return allowance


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
    from apps.warehouse.document_service import sync_group_after_child_cancel

    sync_group_after_child_cancel(obj, user, clean)
    return obj


@transaction.atomic
def create_director_cash_flow(validated_data: dict, user) -> DirectorCashFlow:
    validate_period_open(validated_data.get("date"))
    dir_user = validated_data.get("director_user")
    if dir_user is not None and not validated_data.get("director_name"):
        validated_data["director_name"] = dir_user.full_name or dir_user.username
    if not (validated_data.get("director_name") or "").strip():
        raise ValidationError({"director_name": "Boshliq ismi kiritilishi shart."})

    flow = DirectorCashFlow.objects.create(**validated_data, created_by=user)
    action_label = "Kassadan oldi" if flow.direction == DirectorCashDirection.TAKE else "Kassaga qaytardi"
    method_label = "Naqd" if flow.payment_method == PaymentMethod.CASH else "Shotdan"
    summary = (
        f"Boshliq ({action_label}, {method_label}) — {flow.project.name}: "
        f"{flow.director_name} — {flow.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="DirectorCashFlow",
        object_id=flow.id,
        project=flow.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return flow


@transaction.atomic
def create_debtor(validated_data: dict, user) -> Debtor:
    validate_period_open(validated_data.get("date"))
    debtor = Debtor.objects.create(**validated_data, created_by=user)
    summary = (
        f"Qarzdor qo'shildi — {debtor.project.name}: {debtor.debtor_name} — "
        f"{debtor.total_debt_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="Debtor",
        object_id=debtor.id,
        project=debtor.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return debtor


@transaction.atomic
def cancel_debtor(debtor: Debtor, user, reason: str) -> Debtor:
    debtor = Debtor.objects.select_for_update().select_related("project").get(pk=debtor.pk)
    clean = validate_cancel(debtor, user, reason)
    now = timezone.now()

    debtor.is_cancelled = True
    debtor.cancelled_at = now
    debtor.cancelled_by = user
    debtor.cancel_reason = clean
    debtor.save(update_fields=["is_cancelled", "cancelled_at", "cancelled_by", "cancel_reason", "updated_at"])

    DebtorPayment.objects.filter(debtor=debtor, is_cancelled=False).update(
        is_cancelled=True,
        cancelled_at=now,
        cancelled_by=user,
        cancel_reason=f"Qarzdor yozuvi bekor qilingani sababli: {clean}",
    )

    summary = f"BEKOR QILINDI (Qarzdor) — {debtor.project.name}: {debtor.debtor_name} (#{debtor.id}). Sabab: {clean}"
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CANCEL,
        model_name="Debtor",
        object_id=debtor.id,
        project=debtor.project,
        summary=summary,
        event_type="CANCELLED_TRANSACTION",
    )
    return debtor


@transaction.atomic
def create_debtor_payment(validated_data: dict, user) -> DebtorPayment:
    validate_period_open(validated_data.get("date"))
    debtor = Debtor.objects.select_for_update().select_related("project").get(
        pk=validated_data["debtor"].pk
    )
    if debtor.is_cancelled:
        raise ValidationError({"debtor": "Bekor qilingan qarzdor yozuviga to'lov kiritib bo'lmaydi."})
    if user.role == UserRole.OPERATOR and debtor.created_by_id != user.id:
        raise PermissionDenied("Operator faqat o'zi kiritgan qarzdor yozuviga to'lov qabul qila oladi.")

    already_paid = _sum(debtor.payments.filter(is_cancelled=False), "amount_uzs")
    new_uzs = _calc_uzs_amount(validated_data)
    if already_paid + new_uzs > debtor.total_debt_uzs:
        rem = max(ZERO, debtor.total_debt_uzs - already_paid)
        raise ValidationError(
            {"amount": f"To'lov qoldiq qarzdan oshib ketdi. Qolgan qarz: {rem:,.2f} so'm."}
        )

    validated_data["project"] = debtor.project
    validated_data["debtor"] = debtor
    payment = DebtorPayment.objects.create(**validated_data, created_by=user)

    method_label = "Naqd" if payment.payment_method == PaymentMethod.CASH else "Shotdan"
    summary = (
        f"Qarzdor to'lovi ({method_label}) — {debtor.project.name}: {debtor.debtor_name} "
        f"— {payment.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="DebtorPayment",
        object_id=payment.id,
        project=debtor.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return payment


@transaction.atomic
def create_opening_supplier_debt(validated_data: dict, user) -> OpeningSupplierDebt:
    validate_period_open(validated_data.get("date"))
    debt = OpeningSupplierDebt.objects.create(**validated_data, created_by=user)
    summary = (
        f"Boshlang'ich yetkazib beruvchi qarzi — {debt.project.name}: {debt.supplier.name} "
        f"[{debt.category.name}] — {debt.amount_uzs:,.2f} so'm"
    )
    record_audit_and_broadcast(
        user=user,
        action=AuditAction.CREATE,
        model_name="OpeningSupplierDebt",
        object_id=debt.id,
        project=debt.project,
        summary=summary,
        event_type="NEW_TRANSACTION",
    )
    return debt


@transaction.atomic
def update_finance_record(obj, validated_data: dict, user, label: str = ""):
    """Atomically update a finance record while preserving parent/child debt and overpayment invariants."""
    cls = obj.__class__
    locked = cls.objects.select_for_update().select_related("project").get(pk=obj.pk)
    if locked.is_cancelled:
        raise ValidationError({"detail": "Bekor qilingan hujjatni tahrirlab bo'lmaydi."})

    data = dict(validated_data)

    if isinstance(locked, SupplierPayment):
        income = data.get("material_income", locked.material_income)
        if income is not None:
            income = MaterialIncome.objects.select_for_update().select_related("material__category").get(pk=income.pk)
            if income.is_cancelled:
                raise ValidationError({"material_income": "Bekor qilingan kirim hujjatiga to'lov bog'lab bo'lmaydi."})
            if user.role == UserRole.OPERATOR and income.created_by_id != user.id:
                raise PermissionDenied("Operator faqat o'zi kiritgan kirimga to'lov biriktira oladi.")
            already_paid = _sum(
                income.payments.filter(is_cancelled=False).exclude(pk=locked.pk), "amount_uzs"
            )
            new_uzs = _calc_uzs_amount(
                {
                    "amount": data.get("amount", locked.amount),
                    "currency": data.get("currency", locked.currency),
                    "exchange_rate": data.get("exchange_rate", locked.exchange_rate),
                }
            )
            if (new_uzs > locked.amount_uzs or income.pk != locked.material_income_id) and (
                already_paid + new_uzs > income.total_price_uzs
            ):
                rem = max(ZERO, income.total_price_uzs - already_paid)
                raise ValidationError(
                    {"amount": f"To'lov kirim qarzidan oshib ketdi. Qolgan qarz: {rem:,.2f} so'm."}
                )
            data["project"] = income.project
            data["supplier"] = income.supplier
            data["category"] = income.material.category
            data["material_income"] = income

    elif isinstance(locked, HousePurchase):
        data.pop("paid_amount_uzs", None)
        data.pop("payment_method", None)
        new_agreed_uzs = _calc_uzs_amount(
            {
                "amount": data.get("agreed_price", locked.agreed_price),
                "currency": data.get("currency", locked.currency),
                "exchange_rate": data.get("exchange_rate", locked.exchange_rate),
            }
        )
        paid = _sum(locked.payments.filter(is_cancelled=False), "amount_uzs")
        if new_agreed_uzs < paid:
            raise ValidationError(
                {"agreed_price": f"Kelishilgan narx to'langan summadan ({paid:,.2f} so'm) kam bo'lishi mumkin emas."}
            )

    elif isinstance(locked, HousePurchasePayment):
        hp = data.get("house_purchase", locked.house_purchase)
        hp = HousePurchase.objects.select_for_update().select_related("project").get(pk=hp.pk)
        if hp.is_cancelled:
            raise ValidationError({"house_purchase": "Bekor qilingan uy shartnomasiga to'lov biriktirib bo'lmaydi."})
        if user.role == UserRole.OPERATOR and hp.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan uy kelishuviga to'lov biriktira oladi.")
        other_paid = _sum(hp.payments.filter(is_cancelled=False).exclude(pk=locked.pk), "amount_uzs")
        new_uzs = _calc_uzs_amount(
            {
                "amount": data.get("amount", locked.amount),
                "currency": data.get("currency", locked.currency),
                "exchange_rate": data.get("exchange_rate", locked.exchange_rate),
            }
        )
        if other_paid + new_uzs > hp.agreed_price_uzs:
            rem = max(ZERO, hp.agreed_price_uzs - other_paid)
            raise ValidationError(
                {"amount": f"To'lov qoldiq qarzdan oshib ketdi. Qolgan qarz: {rem:,.2f} so'm."}
            )
        data["project"] = hp.project
        data["house_purchase"] = hp

    elif isinstance(locked, ApartmentAllowance):
        hp = data.get("house_purchase", locked.house_purchase)
        if hp is not None:
            hp = HousePurchase.objects.select_for_update().select_related("project").get(pk=hp.pk)
            if hp.is_cancelled:
                raise ValidationError({"house_purchase": "Bekor qilingan uy shartnomasiga bog'lab bo'lmaydi."})
            if user.role == UserRole.OPERATOR and hp.created_by_id != user.id:
                raise PermissionDenied("Operator faqat o'zi kiritgan uy kelishuviga kvartira puli bog'lay oladi.")
            data["project"] = hp.project
            if not (data.get("recipient_name", locked.recipient_name) or "").strip():
                data["recipient_name"] = hp.owner_name
        elif not (data.get("recipient_name", locked.recipient_name) or "").strip():
            raise ValidationError({"recipient_name": "Kvartira puli oluvchi shaxs ismini kiriting."})

    elif isinstance(locked, Debtor):
        new_tot_uzs = _calc_uzs_amount(
            {
                "amount": data.get("total_debt", locked.total_debt),
                "currency": data.get("currency", locked.currency),
                "exchange_rate": data.get("exchange_rate", locked.exchange_rate),
            }
        )
        paid = _sum(locked.payments.filter(is_cancelled=False), "amount_uzs")
        if new_tot_uzs < paid:
            raise ValidationError(
                {"total_debt": f"Qarz summasi to'langan summadan ({paid:,.2f} so'm) kam bo'lishi mumkin emas."}
            )

    elif isinstance(locked, DebtorPayment):
        debtor = data.get("debtor", locked.debtor)
        debtor = Debtor.objects.select_for_update().select_related("project").get(pk=debtor.pk)
        if debtor.is_cancelled:
            raise ValidationError({"debtor": "Bekor qilingan qarzdor yozuviga to'lov kiritib bo'lmaydi."})
        if user.role == UserRole.OPERATOR and debtor.created_by_id != user.id:
            raise PermissionDenied("Operator faqat o'zi kiritgan qarzdorga to'lov kirita oladi.")
        other_paid = _sum(debtor.payments.filter(is_cancelled=False).exclude(pk=locked.pk), "amount_uzs")
        new_uzs = _calc_uzs_amount(
            {
                "amount": data.get("amount", locked.amount),
                "currency": data.get("currency", locked.currency),
                "exchange_rate": data.get("exchange_rate", locked.exchange_rate),
            }
        )
        if other_paid + new_uzs > debtor.total_debt_uzs:
            rem = max(ZERO, debtor.total_debt_uzs - other_paid)
            raise ValidationError(
                {"amount": f"To'lov qoldiq qarzdan oshib ketdi. Qolgan qarz: {rem:,.2f} so'm."}
            )
        data["project"] = debtor.project
        data["debtor"] = debtor

    elif isinstance(locked, DirectorCashFlow):
        dir_user = data.get("director_user", locked.director_user)
        if dir_user is not None and not (data.get("director_name", locked.director_name) or "").strip():
            data["director_name"] = dir_user.full_name or dir_user.username
        if not (data.get("director_name", locked.director_name) or "").strip():
            raise ValidationError({"director_name": "Boshliq ismi kiritilishi shart."})

    elif isinstance(locked, WorkerPayroll):
        brigade = data.get("brigade", locked.brigade)
        target_project = data.get("project", locked.project)
        if brigade is not None and target_project is not None and brigade.project_id != target_project.id:
            raise ValidationError({"brigade": "Tanlangan brigada boshqa loyihaga tegishli."})
        if brigade is not None and "brigade" in data and not data.get("worker_or_brigade_name"):
            data["worker_or_brigade_name"] = brigade.name
        currency = data.get("currency", locked.currency)
        rate = Decimal("1.00") if currency == Currency.UZS else Decimal(data.get("exchange_rate", locked.exchange_rate))
        data["exchange_rate"] = quantize_money(rate)
        if "accrued_amount_uzs" in data:
            data["accrued_amount_uzs"] = quantize_money(Decimal(data["accrued_amount_uzs"]) * rate)
        if "paid_amount_uzs" in data:
            data["paid_amount_uzs"] = quantize_money(Decimal(data["paid_amount_uzs"]) * rate)
        final_accrued = data.get("accrued_amount_uzs", locked.accrued_amount_uzs)
        final_paid = data.get("paid_amount_uzs", locked.paid_amount_uzs)
        if final_accrued == ZERO and final_paid == ZERO:
            raise ValidationError({"detail": "Hisoblangan haq yoki berilgan pul 0 dan katta bo'lishi kerak."})

    for attr, val in data.items():
        setattr(locked, attr, val)
    locked.save()

    record_audit_and_broadcast(
        user=user,
        action=AuditAction.UPDATE,
        model_name=cls.__name__,
        object_id=locked.id,
        project=locked.project,
        summary=f"Tahrirlandi ({label or cls.__name__} #{locked.id}) — {locked.project.name}",
        event_type="NEW_TRANSACTION",
    )
    return locked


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


def _compute_plita_meters(
    incomes_qs,
    opening_stocks_qs,
    transfers_in_qs,
    expenses_qs,
    transfers_out_qs,
    stocks_qs,
    *,
    include_transfers: bool,
    plita_income_rows: list[dict] | None = None,
) -> dict[str, Decimal]:
    """Sum total brought, used, and remaining meters for PLITA records."""
    total_meters = ZERO
    inc_by_mat: dict[int, tuple[Decimal, Decimal]] = {}
    income_rows = (
        plita_income_rows
        if plita_income_rows is not None
        else incomes_qs.filter(material__category__code="PLITA").values(
            "material_id", "quantity", "size_spec", "material__standard_length_m", "material__name"
        )
    )
    for r in income_rows:
        len_m = extract_plita_length_m(r["size_spec"], r["material__standard_length_m"], r["material__name"])
        m_val = r["quantity"] * len_m
        total_meters += m_val
        prev_q, prev_m = inc_by_mat.get(r["material_id"], (ZERO, ZERO))
        inc_by_mat[r["material_id"]] = (prev_q + r["quantity"], prev_m + m_val)

    for r in opening_stocks_qs.filter(material__category__code="PLITA").values(
        "quantity", "material__standard_length_m", "material__name"
    ):
        total_meters += r["quantity"] * extract_plita_length_m("", r["material__standard_length_m"], r["material__name"])

    if include_transfers:
        for r in transfers_in_qs.filter(material__category__code="PLITA").values(
            "quantity", "material__standard_length_m", "material__name"
        ):
            total_meters += r["quantity"] * extract_plita_length_m(
                "", r["material__standard_length_m"], r["material__name"]
            )

    used_meters = ZERO
    for r in expenses_qs.filter(material__category__code="PLITA").values(
        "quantity", "material__standard_length_m", "material__name"
    ):
        used_meters += r["quantity"] * extract_plita_length_m("", r["material__standard_length_m"], r["material__name"])

    if include_transfers:
        for r in transfers_out_qs.filter(material__category__code="PLITA").values(
            "quantity", "material__standard_length_m", "material__name"
        ):
            used_meters += r["quantity"] * extract_plita_length_m(
                "", r["material__standard_length_m"], r["material__name"]
            )

    remaining_meters = ZERO
    for r in stocks_qs.filter(material__category__code="PLITA").values(
        "material_id", "quantity_remaining", "material__standard_length_m", "material__name"
    ):
        rem_q = r["quantity_remaining"]
        if rem_q <= ZERO:
            continue
        std_len = extract_plita_length_m("", r["material__standard_length_m"], r["material__name"])
        if std_len > ZERO:
            remaining_meters += rem_q * std_len
        elif r["material_id"] in inc_by_mat:
            b_q, b_m = inc_by_mat[r["material_id"]]
            if b_q > ZERO:
                remaining_meters += (b_m / b_q) * rem_q

    return {
        "total_meters": total_meters,
        "used_meters": used_meters,
        "remaining_meters": remaining_meters,
    }


def _apply_date_range(qs, date_from: date | None, date_to: date | None):
    if date_from:
        qs = qs.filter(date__gte=date_from)
    if date_to:
        qs = qs.filter(date__lte=date_to)
    return qs


def get_dashboard_cards(
    project_ids: list[int] | None = None,
    operator_user=None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[dict]:
    incomes_qs = _apply_date_range(MaterialIncome.objects.filter(is_cancelled=False), date_from, date_to)
    opening_stocks_qs = _apply_date_range(OpeningStock.objects.filter(is_cancelled=False), date_from, date_to)
    mat_expenses_qs = _apply_date_range(MaterialExpense.objects.filter(is_cancelled=False), date_from, date_to)
    transfers_in_qs = _apply_date_range(MaterialTransfer.objects.filter(is_cancelled=False), date_from, date_to)
    transfers_out_qs = _apply_date_range(MaterialTransfer.objects.filter(is_cancelled=False), date_from, date_to)
    stocks_qs = ProjectStock.objects.all()
    payments_qs = _apply_date_range(SupplierPayment.objects.filter(is_cancelled=False), date_from, date_to)
    opening_sup_debts_qs = _apply_date_range(OpeningSupplierDebt.objects.filter(is_cancelled=False), date_from, date_to)
    payroll_qs = _apply_date_range(WorkerPayroll.objects.filter(is_cancelled=False), date_from, date_to)
    expenses_qs = _apply_date_range(ProjectExpense.objects.filter(is_cancelled=False), date_from, date_to)
    revenues_qs = _apply_date_range(ProjectRevenue.objects.filter(is_cancelled=False), date_from, date_to)
    houses_qs = _apply_date_range(HousePurchase.objects.filter(is_cancelled=False), date_from, date_to)
    house_payments_qs = _apply_date_range(HousePurchasePayment.objects.filter(is_cancelled=False), date_from, date_to)
    allowances_qs = _apply_date_range(ApartmentAllowance.objects.filter(is_cancelled=False), date_from, date_to)
    director_qs = _apply_date_range(DirectorCashFlow.objects.filter(is_cancelled=False), date_from, date_to)
    debtors_qs = _apply_date_range(Debtor.objects.filter(is_cancelled=False), date_from, date_to)
    debtor_payments_qs = _apply_date_range(DebtorPayment.objects.filter(is_cancelled=False), date_from, date_to)
    returns_qs = _apply_date_range(MaterialReturn.objects.filter(is_cancelled=False), date_from, date_to)

    if project_ids is not None:
        incomes_qs = incomes_qs.filter(project_id__in=project_ids)
        opening_stocks_qs = opening_stocks_qs.filter(project_id__in=project_ids)
        mat_expenses_qs = mat_expenses_qs.filter(project_id__in=project_ids)
        transfers_in_qs = transfers_in_qs.filter(to_project_id__in=project_ids)
        transfers_out_qs = transfers_out_qs.filter(from_project_id__in=project_ids)
        stocks_qs = stocks_qs.filter(project_id__in=project_ids)
        payments_qs = payments_qs.filter(project_id__in=project_ids)
        opening_sup_debts_qs = opening_sup_debts_qs.filter(project_id__in=project_ids)
        payroll_qs = payroll_qs.filter(project_id__in=project_ids)
        expenses_qs = expenses_qs.filter(project_id__in=project_ids)
        revenues_qs = revenues_qs.filter(project_id__in=project_ids)
        houses_qs = houses_qs.filter(project_id__in=project_ids)
        house_payments_qs = house_payments_qs.filter(project_id__in=project_ids)
        allowances_qs = allowances_qs.filter(project_id__in=project_ids)
        director_qs = director_qs.filter(project_id__in=project_ids)
        debtors_qs = debtors_qs.filter(project_id__in=project_ids)
        debtor_payments_qs = debtor_payments_qs.filter(project_id__in=project_ids)
        returns_qs = returns_qs.filter(project_id__in=project_ids)

    if operator_user is not None:
        incomes_qs = incomes_qs.filter(created_by=operator_user)
        opening_stocks_qs = opening_stocks_qs.filter(created_by=operator_user)
        mat_expenses_qs = mat_expenses_qs.filter(created_by=operator_user)
        transfers_in_qs = transfers_in_qs.filter(created_by=operator_user)
        transfers_out_qs = transfers_out_qs.filter(created_by=operator_user)
        payments_qs = payments_qs.filter(created_by=operator_user)
        opening_sup_debts_qs = opening_sup_debts_qs.filter(created_by=operator_user)
        payroll_qs = payroll_qs.filter(created_by=operator_user)
        expenses_qs = expenses_qs.filter(created_by=operator_user)
        revenues_qs = revenues_qs.filter(created_by=operator_user)
        houses_qs = houses_qs.filter(created_by=operator_user)
        house_payments_qs = house_payments_qs.filter(created_by=operator_user)
        allowances_qs = allowances_qs.filter(created_by=operator_user)
        director_qs = director_qs.filter(created_by=operator_user)
        debtors_qs = debtors_qs.filter(created_by=operator_user)
        debtor_payments_qs = debtor_payments_qs.filter(created_by=operator_user)
        returns_qs = returns_qs.filter(created_by=operator_user)

    # Aggregate materials dynamically across all active MaterialCategory rows
    income_by_cat = {
        row["material__category__code"]: row
        for row in incomes_qs.values("material__category__code").annotate(
            qty=Coalesce(Sum("quantity"), ZERO),
            sec_qty=Coalesce(Sum("secondary_quantity"), ZERO),
            total_cost=Coalesce(Sum("total_price_uzs"), ZERO),
        )
    }
    opening_by_cat = {
        row["material__category__code"]: row
        for row in opening_stocks_qs.values("material__category__code").annotate(
            qty=Coalesce(Sum("quantity"), ZERO),
            sec_qty=Coalesce(Sum("secondary_quantity"), ZERO),
            total_val=Coalesce(Sum("total_value_uzs"), ZERO),
        )
    }
    opening_sup_debt_by_cat = {
        row["category__code"]: row["debt"]
        for row in opening_sup_debts_qs.values("category__code").annotate(debt=Coalesce(Sum("amount_uzs"), ZERO))
    }
    used_by_cat = {
        row["material__category__code"]: row["qty"]
        for row in mat_expenses_qs.values("material__category__code").annotate(
            qty=Coalesce(Sum("quantity"), ZERO)
        )
    }
    transfer_in_by_cat = {}
    transfer_out_by_cat = {}
    if project_ids is not None:
        transfer_in_by_cat = {
            row["material__category__code"]: row
            for row in transfers_in_qs.values("material__category__code").annotate(
                qty=Coalesce(Sum("quantity"), ZERO),
                sec_qty=Coalesce(Sum("secondary_quantity"), ZERO),
            )
        }
        transfer_out_by_cat = {
            row["material__category__code"]: row["qty"]
            for row in transfers_out_qs.values("material__category__code").annotate(
                qty=Coalesce(Sum("quantity"), ZERO)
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
    return_debt_by_cat: dict[str, Decimal] = {}
    ret_refund_c = ZERO
    ret_refund_b = ZERO
    for row in returns_qs.values("material__category__code", "refund_method").annotate(
        ret=Coalesce(Sum("total_uzs"), ZERO)
    ):
        method = row["refund_method"]
        val = row["ret"]
        if method == ReturnRefundMethod.DEBT_REDUCTION:
            code = row["material__category__code"]
            return_debt_by_cat[code] = return_debt_by_cat.get(code, ZERO) + val
        elif method == ReturnRefundMethod.CASH_REFUND:
            ret_refund_c += val
        elif method == ReturnRefundMethod.BANK_REFUND:
            ret_refund_b += val

    # Plita size specs summary (top 4 sizes) and total meters from one PLITA income query
    plita_income_rows = list(
        incomes_qs.filter(material__category__code="PLITA").values(
            "material_id", "size_spec", "quantity", "material__standard_length_m", "material__name"
        )
    )
    plita_size_groups: dict[str, dict[str, Decimal]] = {}
    for r in plita_income_rows:
        spec = r["size_spec"]
        if not spec:
            continue
        len_m = extract_plita_length_m(spec, r["material__standard_length_m"], r["material__name"])
        entry = plita_size_groups.setdefault(spec, {"qty": ZERO, "meters": ZERO})
        entry["qty"] += r["quantity"]
        entry["meters"] += r["quantity"] * len_m
    plita_sizes_out = [
        {"size_spec": spec, "quantity": f"{vals['qty']:.2f}", "meters": f"{vals['meters']:.2f}"}
        for spec, vals in sorted(plita_size_groups.items(), key=lambda kv: kv[1]["qty"], reverse=True)[:4]
    ]
    plita_meters = _compute_plita_meters(
        incomes_qs,
        opening_stocks_qs,
        transfers_in_qs,
        mat_expenses_qs,
        transfers_out_qs,
        stocks_qs,
        include_transfers=project_ids is not None,
        plita_income_rows=plita_income_rows,
    )

    categories = list(MaterialCategory.objects.filter(is_cancelled=False).order_by("display_order", "id"))
    material_cards: list[dict] = []
    food_cat = None
    for cat in categories:
        if cat.code == "FOOD":
            food_cat = cat
            continue
        code = cat.code
        inc = income_by_cat.get(code, {})
        opn = opening_by_cat.get(code, {})
        tr_in = transfer_in_by_cat.get(code, {})
        stk = stock_by_cat.get(code, {})
        total_qty = inc.get("qty", ZERO) + opn.get("qty", ZERO) + tr_in.get("qty", ZERO)
        total_sec = inc.get("sec_qty", ZERO) + opn.get("sec_qty", ZERO) + tr_in.get("sec_qty", ZERO)
        used_qty = used_by_cat.get(code, ZERO) + transfer_out_by_cat.get(code, ZERO)
        total_cost = inc.get("total_cost", ZERO) + opening_sup_debt_by_cat.get(code, ZERO) - return_debt_by_cat.get(code, ZERO)
        paid = paid_by_cat.get(code, ZERO)
        debt = total_cost - paid
        material_cards.append(
            {
                "code": code,
                "kind": "material",
                "title": cat.name,
                "unit_label": cat.unit_label,
                "secondary_unit_label": cat.secondary_unit_label,
                "total_quantity": f"{total_qty:.2f}",
                "secondary_quantity": f"{total_sec:.2f}",
                "used_quantity": f"{used_qty:.2f}",
                "remaining_quantity": f"{stk.get('rem_qty', ZERO):.2f}",
                "remaining_secondary": f"{stk.get('rem_sec', ZERO):.2f}",
                "total_cost_uzs": f"{total_cost:.2f}",
                "paid_uzs": f"{paid:.2f}",
                "debt_uzs": f"{debt:.2f}",
                "size_specs": plita_sizes_out if code == "PLITA" else [],
                **(
                    {
                        "total_meters": f"{plita_meters['total_meters']:.2f}",
                        "used_meters": f"{plita_meters['used_meters']:.2f}",
                        "remaining_meters": f"{plita_meters['remaining_meters']:.2f}",
                    }
                    if code == "PLITA"
                    else {}
                ),
                "route": f"/materials/{code}",
            }
        )

    f_inc = income_by_cat.get("FOOD", {})
    f_opn = opening_by_cat.get("FOOD", {})
    f_tr = transfer_in_by_cat.get("FOOD", {})
    f_stk = stock_by_cat.get("FOOD", {})
    food_total_qty = f_inc.get("qty", ZERO) + f_opn.get("qty", ZERO) + f_tr.get("qty", ZERO)
    food_used_qty = used_by_cat.get("FOOD", ZERO) + transfer_out_by_cat.get("FOOD", ZERO)
    food_total_cost = f_inc.get("total_cost", ZERO) + opening_sup_debt_by_cat.get("FOOD", ZERO) - return_debt_by_cat.get("FOOD", ZERO)
    food_paid = paid_by_cat.get("FOOD", ZERO)
    food_debt = food_total_cost - food_paid
    food_products_count = Material.objects.filter(category__code="FOOD", is_cancelled=False).count()
    food_card = {
        "code": "OZIQ_OVQAT",
        "kind": "food",
        "title": "Oziq-ovqat",
        "products_count": food_products_count,
        "unit_label": food_cat.unit_label if food_cat else "kg",
        "total_quantity": f"{food_total_qty:.2f}",
        "used_quantity": f"{food_used_qty:.2f}",
        "remaining_quantity": f"{f_stk.get('rem_qty', ZERO):.2f}",
        "total_cost_uzs": f"{food_total_cost:.2f}",
        "paid_uzs": f"{food_paid:.2f}",
        "debt_uzs": f"{food_debt:.2f}",
        "route": "/food",
    }

    # Aggregate expenses cleanly in one query (opening expense vs extra expenses, cash vs bank)
    exp_agg = expenses_qs.aggregate(
        opening=Coalesce(Sum("amount_uzs", filter=Q(category="OPENING_EXPENSE")), ZERO),
        ext_cash=Coalesce(Sum("amount_uzs", filter=Q(payment_method=PaymentMethod.CASH)), ZERO),
        ext_bank=Coalesce(Sum("amount_uzs", filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), ZERO),
    )
    opening_expense_total = exp_agg["opening"]
    ext_c = exp_agg["ext_cash"]
    ext_b = exp_agg["ext_bank"]
    extra_expense_total = (ext_c + ext_b) - opening_expense_total
    extra_card = {
        "code": "QOSHIMCHA_XARAJAT",
        "kind": "extra_expense",
        "title": "Qo'shimcha xarajatlar",
        "total_uzs": f"{extra_expense_total:.2f}",
        "route": "/daily-expenses",
    }

    # Worker payroll card (one conditional aggregate covering totals + cash/bank breakdown)
    payroll_agg = payroll_qs.aggregate(
        accrued=Coalesce(Sum("accrued_amount_uzs"), ZERO),
        paid=Coalesce(Sum("paid_amount_uzs"), ZERO),
        cash=Coalesce(Sum("paid_amount_uzs", filter=Q(payment_method=PaymentMethod.CASH)), ZERO),
        bank=Coalesce(Sum("paid_amount_uzs", filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), ZERO),
    )
    payroll_debt = payroll_agg["accrued"] - payroll_agg["paid"]
    pr_c, pr_b = payroll_agg["cash"], payroll_agg["bank"]
    payroll_card = {
        "code": "ISHCHILAR_HAQI",
        "kind": "payroll",
        "title": "Ishchilar haqi",
        "accrued_uzs": f"{payroll_agg['accrued']:.2f}",
        "paid_uzs": f"{payroll_agg['paid']:.2f}",
        "debt_uzs": f"{payroll_debt:.2f}",
        "route": "/payroll",
    }

    # House purchases card (1 query for houses + 1 cash/bank query for house payments)
    houses_agg = houses_qs.aggregate(
        cnt=Count("id"),
        agreed=Coalesce(Sum("agreed_price_uzs"), ZERO),
    )
    houses_count = houses_agg["cnt"]
    houses_agreed = houses_agg["agreed"]
    hp_c, hp_b = _sum_cash_bank(house_payments_qs, "amount_uzs")
    houses_paid = hp_c + hp_b
    houses_debt = houses_agreed - houses_paid
    house_purchase_card = {
        "code": "SOTIB_OLINGAN_UYLAR",
        "kind": "house_purchase",
        "title": "Sotib olingan uylar",
        "houses_count": houses_count,
        "agreed_uzs": f"{houses_agreed:.2f}",
        "paid_uzs": f"{houses_paid:.2f}",
        "debt_uzs": f"{houses_debt:.2f}",
        "route": "/houses",
    }

    # Apartment allowances card (1 query for count + cash + bank)
    allowances_agg = allowances_qs.aggregate(
        cnt=Count("id"),
        cash=Coalesce(Sum("amount_uzs", filter=Q(payment_method=PaymentMethod.CASH)), ZERO),
        bank=Coalesce(Sum("amount_uzs", filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), ZERO),
    )
    allowances_count = allowances_agg["cnt"]
    al_c = allowances_agg["cash"]
    al_b = allowances_agg["bank"]
    allowances_total = al_c + al_b
    apartment_allowance_card = {
        "code": "KVARTIRA_PULI",
        "kind": "apartment_allowance",
        "title": "Odamlarga berilgan kvartira puli",
        "payments_count": allowances_count,
        "total_uzs": f"{allowances_total:.2f}",
        "route": "/rent",
    }

    # Cash & Bank financial summaries (1 conditional aggregate per table)
    pay_c, pay_b = _sum_cash_bank(payments_qs, "amount_uzs")
    cash_revenue, bank_revenue = _sum_cash_bank(revenues_qs, "amount_uzs")
    dp_c, dp_b = _sum_cash_bank(debtor_payments_qs, "amount_uzs")
    dcf_agg = director_qs.aggregate(
        take_c=Coalesce(
            Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.TAKE, payment_method=PaymentMethod.CASH)),
            ZERO,
        ),
        take_b=Coalesce(
            Sum(
                "amount_uzs",
                filter=Q(direction=DirectorCashDirection.TAKE, payment_method=PaymentMethod.BANK_TRANSFER),
            ),
            ZERO,
        ),
        ret_c=Coalesce(
            Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.RETURN, payment_method=PaymentMethod.CASH)),
            ZERO,
        ),
        ret_b=Coalesce(
            Sum(
                "amount_uzs",
                filter=Q(direction=DirectorCashDirection.RETURN, payment_method=PaymentMethod.BANK_TRANSFER),
            ),
            ZERO,
        ),
    )
    d_take_c, d_take_b = dcf_agg["take_c"], dcf_agg["take_b"]
    d_ret_c, d_ret_b = dcf_agg["ret_c"], dcf_agg["ret_b"]

    cash_expense = pay_c + pr_c + ext_c + hp_c + al_c
    cash_balance = (cash_revenue + dp_c + d_ret_c + ret_refund_c) - (cash_expense + d_take_c)
    bank_expense = pay_b + pr_b + ext_b + hp_b + al_b
    bank_balance = (bank_revenue + dp_b + d_ret_b + ret_refund_b) - (bank_expense + d_take_b)

    total_expense = cash_expense + bank_expense
    total_revenue = cash_revenue + bank_revenue + dp_c + dp_b + ret_refund_c + ret_refund_b
    net_balance = cash_balance + bank_balance
    opening_expense_card = {
        "code": "OSTATKA_XARAJAT",
        "kind": "opening_expense",
        "title": "Ostatka (Boshlang'ich xarajat)",
        "opening_uzs": f"{opening_expense_total:.2f}",
        "subsequent_uzs": f"{(total_expense - opening_expense_total):.2f}",
        "total_uzs": f"{total_expense:.2f}",
        "route": "/opening-balances?tab=expenses",
    }

    director_taken = d_take_c + d_take_b
    director_returned = d_ret_c + d_ret_b
    director_held = director_taken - director_returned

    debtors_total = _sum(debtors_qs, "total_debt_uzs")
    debtors_paid = dp_c + dp_b
    debtors_remaining = debtors_total - debtors_paid

    director_card = {
        "code": "BOSHLQ_KASSA",
        "kind": "director_cash",
        "title": "Boshliqlar kassa hisob-kitobi",
        "taken_uzs": f"{director_taken:.2f}",
        "returned_uzs": f"{director_returned:.2f}",
        "held_uzs": f"{director_held:.2f}",
        "route": "/director-cash",
    }
    debtors_card = {
        "code": "QARZDORLAR",
        "kind": "debtors",
        "title": "Qarzdorlar (Bizga qarz)",
        "total_uzs": f"{debtors_total:.2f}",
        "paid_uzs": f"{debtors_paid:.2f}",
        "remaining_uzs": f"{debtors_remaining:.2f}",
        "route": "/opening-balances?tab=debtors",
    }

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
        "revenue_uzs": f"{cash_revenue + dp_c + ret_refund_c:.2f}",
        "balance_uzs": f"{cash_balance:.2f}",
        "route": "/daily-expenses",
    }
    bank_card = {
        "code": "SHOT_PUL",
        "kind": "finance_bank",
        "title": "Shotdan o'tkazilgan pul",
        "expense_uzs": f"{bank_expense:.2f}",
        "revenue_uzs": f"{bank_revenue + dp_b + ret_refund_b:.2f}",
        "balance_uzs": f"{bank_balance:.2f}",
        "route": "/daily-expenses",
    }

    return [
        *material_cards,
        food_card,
        opening_expense_card,
        extra_card,
        payroll_card,
        house_purchase_card,
        apartment_allowance_card,
        director_card,
        debtors_card,
        opshiy_card,
        cash_card,
        bank_card,
    ]


def _get_daily_expense_totals(project_ids, operator_user, day: date) -> dict:
    """Lightweight aggregate of daily cash/bank expenses for dashboard summary without loading ORM objects."""
    def _day_sum(model, field: str) -> tuple[Decimal, Decimal]:
        qs = model.objects.filter(date=day, is_cancelled=False)
        if project_ids is not None:
            qs = qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        return _sum_cash_bank(qs, field)

    c_tot = ZERO
    b_tot = ZERO
    for mdl, fld in (
        (SupplierPayment, "amount_uzs"),
        (WorkerPayroll, "paid_amount_uzs"),
        (ProjectExpense, "amount_uzs"),
        (HousePurchasePayment, "amount_uzs"),
        (ApartmentAllowance, "amount_uzs"),
    ):
        c, b = _day_sum(mdl, fld)
        c_tot += c
        b_tot += b
    return {
        "cash_uzs": f"{c_tot:.2f}",
        "bank_uzs": f"{b_tot:.2f}",
        "total_uzs": f"{(c_tot + b_tot):.2f}",
    }


def get_dashboard_summary(
    user,
    project_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict:
    from django.conf import settings as dj_settings
    from django.core.cache import cache

    project_ids, operator_user = _resolve_scope(user, project_id)
    cache_ttl = int(getattr(dj_settings, "DASHBOARD_CACHE_TTL", 0) or 0)
    cache_key = None
    if cache_ttl > 0:
        ver = cache.get("dash_ver") or "0"
        scope_tag = f"op{operator_user.id}" if operator_user else f"p{','.join(map(str, project_ids)) if project_ids is not None else 'all'}"
        cache_key = f"dash_sum:{ver}:{scope_tag}:{project_id or 'all'}:{date_from}:{date_to}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    cards = get_dashboard_cards(
        project_ids=project_ids,
        operator_user=operator_user,
        date_from=date_from,
        date_to=date_to,
    )

    mat_cards = [c for c in cards if c["kind"] == "material"]
    mat_cost = sum((Decimal(c["total_cost_uzs"]) for c in mat_cards), ZERO)
    mat_paid = sum((Decimal(c["paid_uzs"]) for c in mat_cards), ZERO)
    mat_debt = sum((Decimal(c["debt_uzs"]) for c in mat_cards), ZERO)
    food_card = next((c for c in cards if c["kind"] == "food"), None)
    food_products_count = int(food_card["products_count"]) if food_card else 0
    food_cost = Decimal(food_card["total_cost_uzs"]) if food_card else ZERO
    food_paid = Decimal(food_card["paid_uzs"]) if food_card else ZERO
    food_debt = Decimal(food_card["debt_uzs"]) if food_card else ZERO
    pay_card = next((c for c in cards if c["kind"] == "payroll"), None)
    open_exp_card = next((c for c in cards if c["kind"] == "opening_expense"), None)
    ext_card = next((c for c in cards if c["kind"] == "extra_expense"), None)
    house_card = next((c for c in cards if c["kind"] == "house_purchase"), None)
    allow_card = next((c for c in cards if c["kind"] == "apartment_allowance"), None)
    dir_card = next((c for c in cards if c["kind"] == "director_cash"), None)
    deb_card = next((c for c in cards if c["kind"] == "debtors"), None)
    pay_acc = Decimal(pay_card["accrued_uzs"]) if pay_card else ZERO
    pay_paid = Decimal(pay_card["paid_uzs"]) if pay_card else ZERO
    pay_debt = Decimal(pay_card["debt_uzs"]) if pay_card else ZERO
    ext_total = Decimal(ext_card["total_uzs"]) if ext_card else ZERO
    houses_count = int(house_card["houses_count"]) if house_card else 0
    houses_agreed = Decimal(house_card["agreed_uzs"]) if house_card else ZERO
    houses_paid = Decimal(house_card["paid_uzs"]) if house_card else ZERO
    houses_debt = Decimal(house_card["debt_uzs"]) if house_card else ZERO
    allow_total = Decimal(allow_card["total_uzs"]) if allow_card else ZERO

    summary_totals = {
        "materials_count": len(mat_cards),
        "materials_total_cost_uzs": f"{mat_cost:.2f}",
        "materials_paid_uzs": f"{mat_paid:.2f}",
        "materials_debt_uzs": f"{mat_debt:.2f}",
        "food_products_count": food_products_count,
        "food_total_cost_uzs": f"{food_cost:.2f}",
        "food_paid_uzs": f"{food_paid:.2f}",
        "food_debt_uzs": f"{food_debt:.2f}",
        "payroll_accrued_uzs": f"{pay_acc:.2f}",
        "payroll_paid_uzs": f"{pay_paid:.2f}",
        "payroll_debt_uzs": f"{pay_debt:.2f}",
        "opening_expense_uzs": open_exp_card["opening_uzs"] if open_exp_card else "0.00",
        "subsequent_expense_uzs": open_exp_card["subsequent_uzs"] if open_exp_card else "0.00",
        "extra_expense_uzs": f"{ext_total:.2f}",
        "houses_count": houses_count,
        "houses_agreed_uzs": f"{houses_agreed:.2f}",
        "houses_paid_uzs": f"{houses_paid:.2f}",
        "houses_debt_uzs": f"{houses_debt:.2f}",
        "apartment_allowance_uzs": f"{allow_total:.2f}",
        "director_taken_uzs": dir_card["taken_uzs"] if dir_card else "0.00",
        "director_returned_uzs": dir_card["returned_uzs"] if dir_card else "0.00",
        "director_held_uzs": dir_card["held_uzs"] if dir_card else "0.00",
        "debtors_total_uzs": deb_card["total_uzs"] if deb_card else "0.00",
        "debtors_paid_uzs": deb_card["paid_uzs"] if deb_card else "0.00",
        "debtors_remaining_uzs": deb_card["remaining_uzs"] if deb_card else "0.00",
        "total_debt_uzs": f"{(mat_debt + food_debt + pay_debt + houses_debt):.2f}",
    }

    today = timezone.localdate()
    daily = _get_daily_expense_totals(project_ids, operator_user, today)

    # Project comparison table (grouped aggregates)
    projects_qs = ConstructionProject.objects.filter(is_cancelled=False)
    if project_ids is not None:
        projects_qs = projects_qs.filter(id__in=project_ids)
    projects_list = list(projects_qs)
    pids = [p.id for p in projects_list]

    def _grouped(model, field: str) -> dict[int, Decimal]:
        qs = _apply_date_range(model.objects.filter(project_id__in=pids, is_cancelled=False), date_from, date_to)
        if operator_user is not None:
            qs = qs.filter(created_by=operator_user)
        return {
            r["project_id"]: r["s"]
            for r in qs.values("project_id").annotate(s=Coalesce(Sum(field), ZERO))
        }

    incomes_by_p = _grouped(MaterialIncome, "total_price_uzs")
    open_sup_by_p = _grouped(OpeningSupplierDebt, "amount_uzs")
    ret_qs = _apply_date_range(
        MaterialReturn.objects.filter(project_id__in=pids, is_cancelled=False),
        date_from,
        date_to,
    )
    if operator_user is not None:
        ret_qs = ret_qs.filter(created_by=operator_user)
    returns_debt_by_p: dict[int, Decimal] = {}
    ret_cash_by_p: dict[int, Decimal] = {}
    for r in ret_qs.values("project_id").annotate(
        debt=Coalesce(Sum("total_uzs", filter=Q(refund_method=ReturnRefundMethod.DEBT_REDUCTION)), ZERO),
        cash=Coalesce(
            Sum("total_uzs", filter=Q(refund_method__in=[ReturnRefundMethod.CASH_REFUND, ReturnRefundMethod.BANK_REFUND])),
            ZERO,
        ),
    ):
        returns_debt_by_p[r["project_id"]] = r["debt"]
        ret_cash_by_p[r["project_id"]] = r["cash"]
    payments_by_p = _grouped(SupplierPayment, "amount_uzs")
    expenses_by_p = _grouped(ProjectExpense, "amount_uzs")
    revenues_by_p = _grouped(ProjectRevenue, "amount_uzs")
    debtor_paid_by_p = _grouped(DebtorPayment, "amount_uzs")
    houses_agreed_by_p = _grouped(HousePurchase, "agreed_price_uzs")
    houses_paid_by_p = _grouped(HousePurchasePayment, "amount_uzs")
    allowances_by_p = _grouped(ApartmentAllowance, "amount_uzs")
    dcf_qs = _apply_date_range(
        DirectorCashFlow.objects.filter(project_id__in=pids, is_cancelled=False), date_from, date_to
    )
    if operator_user is not None:
        dcf_qs = dcf_qs.filter(created_by=operator_user)
    dcf_by_p = {
        r["project_id"]: (r["taken"], r["returned"])
        for r in dcf_qs.values("project_id").annotate(
            taken=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.TAKE)), ZERO),
            returned=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.RETURN)), ZERO),
        )
    }
    wp_qs = _apply_date_range(
        WorkerPayroll.objects.filter(project_id__in=pids, is_cancelled=False), date_from, date_to
    )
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
        mat_cost = incomes_by_p.get(proj.id, ZERO) + open_sup_by_p.get(proj.id, ZERO) - returns_debt_by_p.get(proj.id, ZERO)
        mat_paid = payments_by_p.get(proj.id, ZERO)
        pay_accrued, pay_paid = payroll_by_p.get(proj.id, (ZERO, ZERO))
        ext_exp = expenses_by_p.get(proj.id, ZERO)
        h_agreed = houses_agreed_by_p.get(proj.id, ZERO)
        h_paid = houses_paid_by_p.get(proj.id, ZERO)
        allow_paid = allowances_by_p.get(proj.id, ZERO)
        d_take, d_ret = dcf_by_p.get(proj.id, (ZERO, ZERO))
        tot_exp = mat_paid + pay_paid + ext_exp + h_paid + allow_paid
        tot_rev = revenues_by_p.get(proj.id, ZERO) + debtor_paid_by_p.get(proj.id, ZERO) + ret_cash_by_p.get(proj.id, ZERO)
        tot_debt = (mat_cost - mat_paid) + (pay_accrued - pay_paid) + (h_agreed - h_paid)
        proj_net = (tot_rev + d_ret) - (tot_exp + d_take)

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
                "net_balance_uzs": f"{proj_net:.2f}",
            }
        )

    feed_qs = AuditLog.objects.select_related("user", "project").all()
    if project_ids is not None:
        feed_qs = feed_qs.filter(project_id__in=project_ids)
    if operator_user is not None:
        feed_qs = feed_qs.filter(user=operator_user)
    recent_feed = [serialize_audit_log(log) for log in feed_qs[:15]]

    payload = {
        "cards": cards,
        "summary_totals": summary_totals,
        "brigade_cards": get_brigade_summary_cards(project_ids=project_ids, operator_user=operator_user),
        "today_date": today.isoformat(),
        "today_expense_uzs": daily["total_uzs"],
        "today_cash_expense_uzs": daily["cash_uzs"],
        "today_bank_expense_uzs": daily["bank_uzs"],
        "project_comparison": comparison,
        "recent_feed": recent_feed,
    }
    if cache_ttl > 0 and cache_key:
        cache.set(cache_key, payload, timeout=cache_ttl)
    return payload


def get_brigade_summary_cards(
    *,
    project_ids: list[int] | None = None,
    operator_user=None,
    payroll_qs=None,
    include_empty_brigades: bool = True,
) -> list[dict]:
    """Aggregate payroll accrued/paid/debt grouped per Brigade (plus unlinked legacy rows by name)."""
    if payroll_qs is None:
        payroll_qs = WorkerPayroll.objects.filter(is_cancelled=False)
        if project_ids is not None:
            payroll_qs = payroll_qs.filter(project_id__in=project_ids)
        if operator_user is not None:
            payroll_qs = payroll_qs.filter(created_by=operator_user)

    linked_agg = {
        r["brigade_id"]: r
        for r in payroll_qs.filter(brigade__isnull=False)
        .values("brigade_id")
        .annotate(
            entries_count=Count("id"),
            accrued=Coalesce(Sum("accrued_amount_uzs"), ZERO),
            paid=Coalesce(Sum("paid_amount_uzs"), ZERO),
        )
    }
    unlinked_agg = list(
        payroll_qs.filter(brigade__isnull=True)
        .values("worker_or_brigade_name")
        .annotate(
            entries_count=Count("id"),
            accrued=Coalesce(Sum("accrued_amount_uzs"), ZERO),
            paid=Coalesce(Sum("paid_amount_uzs"), ZERO),
        )
        .order_by("worker_or_brigade_name")
    )

    brigades_qs = Brigade.objects.filter(is_cancelled=False).select_related("project").order_by("name", "id")
    if project_ids is not None:
        brigades_qs = brigades_qs.filter(project_id__in=project_ids)

    out: list[dict] = []
    for br in brigades_qs:
        agg = linked_agg.get(br.id)
        if not include_empty_brigades and not agg:
            continue
        acc = agg["accrued"] if agg else ZERO
        paid = agg["paid"] if agg else ZERO
        debt = acc - paid
        out.append(
            {
                "brigade_id": br.id,
                "project": br.project_id,
                "project_name": br.project.name if br.project else "",
                "name": br.name,
                "leader_name": br.leader_name,
                "specialty": br.specialty,
                "phone": br.phone,
                "entries_count": agg["entries_count"] if agg else 0,
                "accrued_uzs": f"{acc:.2f}",
                "paid_uzs": f"{paid:.2f}",
                "debt_uzs": f"{debt:.2f}",
            }
        )

    for r in unlinked_agg:
        acc = r["accrued"]
        paid = r["paid"]
        out.append(
            {
                "brigade_id": None,
                "project": None,
                "project_name": "",
                "name": r["worker_or_brigade_name"],
                "leader_name": "",
                "specialty": "Ro'yxatga biriktirilmagan",
                "phone": "",
                "entries_count": r["entries_count"],
                "accrued_uzs": f"{acc:.2f}",
                "paid_uzs": f"{paid:.2f}",
                "debt_uzs": f"{(acc - paid):.2f}",
            }
        )

    out.sort(key=lambda x: (-Decimal(x["debt_uzs"]), -Decimal(x["accrued_uzs"]), x["name"].lower()))
    return out


def get_category_summary(user, category_code: str, project_id: int | None = None) -> dict:
    project_ids, operator_user = _resolve_scope(user, project_id)
    cat = MaterialCategory.objects.filter(code=category_code).first()
    if not cat:
        raise ValidationError({"category_code": "Kategoriya topilmadi."})

    incomes_qs = MaterialIncome.objects.filter(is_cancelled=False, material__category=cat)
    opening_stocks_qs = OpeningStock.objects.filter(is_cancelled=False, material__category=cat)
    expenses_qs = MaterialExpense.objects.filter(is_cancelled=False, material__category=cat)
    transfers_in_qs = MaterialTransfer.objects.filter(is_cancelled=False, material__category=cat)
    transfers_out_qs = MaterialTransfer.objects.filter(is_cancelled=False, material__category=cat)
    stocks_qs = ProjectStock.objects.filter(material__category=cat)
    payments_qs = SupplierPayment.objects.filter(is_cancelled=False, category=cat)
    opening_debts_qs = OpeningSupplierDebt.objects.filter(is_cancelled=False, category=cat)

    if project_ids is not None:
        incomes_qs = incomes_qs.filter(project_id__in=project_ids)
        opening_stocks_qs = opening_stocks_qs.filter(project_id__in=project_ids)
        expenses_qs = expenses_qs.filter(project_id__in=project_ids)
        transfers_in_qs = transfers_in_qs.filter(to_project_id__in=project_ids)
        transfers_out_qs = transfers_out_qs.filter(from_project_id__in=project_ids)
        stocks_qs = stocks_qs.filter(project_id__in=project_ids)
        payments_qs = payments_qs.filter(project_id__in=project_ids)
        opening_debts_qs = opening_debts_qs.filter(project_id__in=project_ids)

    if operator_user is not None:
        incomes_qs = incomes_qs.filter(created_by=operator_user)
        opening_stocks_qs = opening_stocks_qs.filter(created_by=operator_user)
        expenses_qs = expenses_qs.filter(created_by=operator_user)
        transfers_in_qs = transfers_in_qs.filter(created_by=operator_user)
        transfers_out_qs = transfers_out_qs.filter(created_by=operator_user)
        payments_qs = payments_qs.filter(created_by=operator_user)
        opening_debts_qs = opening_debts_qs.filter(created_by=operator_user)

    inc_agg = incomes_qs.aggregate(
        qty=Coalesce(Sum("quantity"), ZERO),
        sec=Coalesce(Sum("secondary_quantity"), ZERO),
        cost=Coalesce(Sum("total_price_uzs"), ZERO),
    )
    opn_agg = opening_stocks_qs.aggregate(
        qty=Coalesce(Sum("quantity"), ZERO),
        sec=Coalesce(Sum("secondary_quantity"), ZERO),
    )
    tr_in_agg = (
        transfers_in_qs.aggregate(
            qty=Coalesce(Sum("quantity"), ZERO),
            sec=Coalesce(Sum("secondary_quantity"), ZERO),
        )
        if project_ids is not None
        else {"qty": ZERO, "sec": ZERO}
    )
    inc_qty = inc_agg["qty"] + opn_agg["qty"] + tr_in_agg["qty"]
    inc_sec = inc_agg["sec"] + opn_agg["sec"] + tr_in_agg["sec"]
    used_qty = _sum(expenses_qs, "quantity") + (
        _sum(transfers_out_qs, "quantity") if project_ids is not None else ZERO
    )
    stk_agg = stocks_qs.aggregate(
        rem_qty=Coalesce(Sum("quantity_remaining"), ZERO),
        rem_sec=Coalesce(Sum("secondary_remaining"), ZERO),
    )
    rem_qty = stk_agg["rem_qty"]
    rem_sec = stk_agg["rem_sec"]
    total_cost = (
        inc_agg["cost"]
        + _sum(opening_debts_qs, "amount_uzs")
        - _sum(
            MaterialReturn.objects.filter(
                is_cancelled=False,
                material__category=cat,
                refund_method=ReturnRefundMethod.DEBT_REDUCTION,
                **({"project_id__in": project_ids} if project_ids is not None else {}),
                **({"created_by": operator_user} if operator_user is not None else {}),
            ),
            "total_uzs",
        )
    )
    paid = _sum(payments_qs, "amount_uzs")

    # Per-product breakdown within this category (4 batched ORM queries)
    inc_by_m = {
        r["material_id"]: (r["qty"], r["sec"], r["cost"])
        for r in incomes_qs.values("material_id").annotate(
            qty=Coalesce(Sum("quantity"), ZERO),
            sec=Coalesce(Sum("secondary_quantity"), ZERO),
            cost=Coalesce(Sum("total_price_uzs"), ZERO),
        )
    }
    opn_by_m = {
        r["material_id"]: (r["qty"], r["sec"], r["val"])
        for r in opening_stocks_qs.values("material_id").annotate(
            qty=Coalesce(Sum("quantity"), ZERO),
            sec=Coalesce(Sum("secondary_quantity"), ZERO),
            val=Coalesce(Sum("total_value_uzs"), ZERO),
        )
    }
    exp_by_m = {
        r["material_id"]: r["qty"]
        for r in expenses_qs.values("material_id").annotate(qty=Coalesce(Sum("quantity"), ZERO))
    }
    stk_by_m = {
        r["material_id"]: (r["rem_qty"], r["rem_sec"], r["val"])
        for r in stocks_qs.values("material_id").annotate(
            rem_qty=Coalesce(Sum("quantity_remaining"), ZERO),
            rem_sec=Coalesce(Sum("secondary_remaining"), ZERO),
            val=Coalesce(Sum("total_value_uzs"), ZERO),
        )
    }
    tr_in_by_m = (
        {
            r["material_id"]: (r["qty"], r["sec"])
            for r in transfers_in_qs.values("material_id").annotate(
                qty=Coalesce(Sum("quantity"), ZERO), sec=Coalesce(Sum("secondary_quantity"), ZERO)
            )
        }
        if project_ids is not None
        else {}
    )
    tr_out_by_m = (
        {
            r["material_id"]: r["qty"]
            for r in transfers_out_qs.values("material_id").annotate(qty=Coalesce(Sum("quantity"), ZERO))
        }
        if project_ids is not None
        else {}
    )
    products_out = []
    for mat in Material.objects.filter(category=cat, is_cancelled=False).order_by("name"):
        iq, isec, icost = inc_by_m.get(mat.id, (ZERO, ZERO, ZERO))
        oq, osec, _ = opn_by_m.get(mat.id, (ZERO, ZERO, ZERO))
        tiq, tisec = tr_in_by_m.get(mat.id, (ZERO, ZERO))
        eq = exp_by_m.get(mat.id, ZERO) + tr_out_by_m.get(mat.id, ZERO)
        rq, rsec, rval = stk_by_m.get(mat.id, (ZERO, ZERO, ZERO))
        products_out.append(
            {
                "id": mat.id,
                "name": mat.name,
                "unit": mat.unit,
                "secondary_unit": mat.secondary_unit,
                "specs": mat.specs,
                "brought_quantity": f"{(iq + oq + tiq):.2f}",
                "brought_secondary": f"{(isec + osec + tisec):.2f}",
                "used_quantity": f"{eq:.2f}",
                "remaining_quantity": f"{rq:.2f}",
                "remaining_secondary": f"{rsec:.2f}",
                "total_cost_uzs": f"{icost:.2f}",
                "remaining_value_uzs": f"{rval:.2f}",
            }
        )

    plita_extra = {}
    if cat.code == "PLITA":
        pm = _compute_plita_meters(
            incomes_qs,
            opening_stocks_qs,
            transfers_in_qs,
            expenses_qs,
            transfers_out_qs,
            stocks_qs,
            include_transfers=project_ids is not None,
        )
        plita_extra = {
            "brought_meters": f"{pm['total_meters']:.2f}",
            "used_meters": f"{pm['used_meters']:.2f}",
            "remaining_meters": f"{pm['remaining_meters']:.2f}",
        }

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
        "products": products_out,
        **plita_extra,
    }


def get_daily_expenses(
    user,
    target_date: date | None = None,
    project_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> dict:
    project_ids, operator_user = _resolve_scope(user, project_id)
    effective_date = target_date or timezone.localdate()

    def _scope_period(qs):
        if date_from or date_to:
            return _apply_date_range(qs, date_from, date_to)
        return qs.filter(date=effective_date)

    payments_qs = _scope_period(
        SupplierPayment.objects.select_related("project", "supplier", "category", "created_by", "doc_group").filter(
            is_cancelled=False
        )
    )
    payroll_qs = _scope_period(
        WorkerPayroll.objects.select_related("project", "created_by", "doc_group").filter(
            is_cancelled=False, paid_amount_uzs__gt=ZERO
        )
    )
    expenses_qs = _scope_period(
        ProjectExpense.objects.select_related("project", "created_by", "doc_group").filter(is_cancelled=False)
    )
    house_payments_qs = _scope_period(
        HousePurchasePayment.objects.select_related(
            "project", "house_purchase", "created_by", "doc_group"
        ).filter(is_cancelled=False)
    )
    allowances_qs = _scope_period(
        ApartmentAllowance.objects.select_related(
            "project", "house_purchase", "created_by", "doc_group"
        ).filter(is_cancelled=False)
    )

    if project_ids is not None:
        payments_qs = payments_qs.filter(project_id__in=project_ids)
        payroll_qs = payroll_qs.filter(project_id__in=project_ids)
        expenses_qs = expenses_qs.filter(project_id__in=project_ids)
        house_payments_qs = house_payments_qs.filter(project_id__in=project_ids)
        allowances_qs = allowances_qs.filter(project_id__in=project_ids)
    if operator_user is not None:
        payments_qs = payments_qs.filter(created_by=operator_user)
        payroll_qs = payroll_qs.filter(created_by=operator_user)
        expenses_qs = expenses_qs.filter(created_by=operator_user)
        house_payments_qs = house_payments_qs.filter(created_by=operator_user)
        allowances_qs = allowances_qs.filter(created_by=operator_user)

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
                "doc_group": p.doc_group_id,
                "doc_number": p.doc_group.doc_number if p.doc_group_id else "",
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
                "doc_group": w.doc_group_id,
                "doc_number": w.doc_group.doc_number if w.doc_group_id else "",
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

    exp_type_map = dict(ExpenseType.objects.values_list("code", "name"))
    for e in expenses_qs:
        if e.payment_method == PaymentMethod.CASH:
            cash_total += e.amount_uzs
        else:
            bank_total += e.amount_uzs
        items.append(
            {
                "id": f"pe-{e.id}",
                "raw_id": e.id,
                "doc_group": e.doc_group_id,
                "doc_number": e.doc_group.doc_number if e.doc_group_id else "",
                "source_type": "PROJECT_EXPENSE",
                "source_label": exp_type_map.get(e.category) or dict(ExpenseCategory.choices).get(e.category, e.category),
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

    for hp in house_payments_qs:
        if hp.payment_method == PaymentMethod.CASH:
            cash_total += hp.amount_uzs
        else:
            bank_total += hp.amount_uzs
        items.append(
            {
                "id": f"hpp-{hp.id}",
                "raw_id": hp.id,
                "doc_group": hp.doc_group_id,
                "doc_number": hp.doc_group.doc_number if hp.doc_group_id else "",
                "source_type": "HOUSE_PURCHASE_PAYMENT",
                "source_label": "Sotib olingan uy to'lovi",
                "project_id": hp.project_id,
                "project_name": hp.project.name,
                "title": f"{hp.house_purchase.owner_name} ({hp.house_purchase.house_address})",
                "notes": hp.notes,
                "payment_method": hp.payment_method,
                "amount_uzs": f"{hp.amount_uzs:.2f}",
                "date": hp.date.isoformat(),
                "created_at": hp.created_at.isoformat(),
                "created_by_name": (hp.created_by.full_name or hp.created_by.username) if hp.created_by else "",
            }
        )

    for a in allowances_qs:
        if a.payment_method == PaymentMethod.CASH:
            cash_total += a.amount_uzs
        else:
            bank_total += a.amount_uzs
        period_lbl = f" ({a.period_month})" if a.period_month else ""
        items.append(
            {
                "id": f"aa-{a.id}",
                "raw_id": a.id,
                "doc_group": a.doc_group_id,
                "doc_number": a.doc_group.doc_number if a.doc_group_id else "",
                "source_type": "APARTMENT_ALLOWANCE",
                "source_label": "Kvartira puli (ijara)",
                "project_id": a.project_id,
                "project_name": a.project.name,
                "title": f"{a.recipient_name}{period_lbl}",
                "notes": a.notes,
                "payment_method": a.payment_method,
                "amount_uzs": f"{a.amount_uzs:.2f}",
                "date": a.date.isoformat(),
                "created_at": a.created_at.isoformat(),
                "created_by_name": (a.created_by.full_name or a.created_by.username) if a.created_by else "",
            }
        )

    items.sort(key=lambda x: (x["created_at"], x["raw_id"]), reverse=True)
    return {
        "date": (date_from or effective_date).isoformat(),
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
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

    def _by_month_cash_bank(qs, field: str) -> tuple[dict[int, Decimal], dict[int, Decimal]]:
        cash_map: dict[int, Decimal] = {}
        bank_map: dict[int, Decimal] = {}
        for r in (
            qs.annotate(m=ExtractMonth("date"))
            .values("m")
            .annotate(
                cash=Coalesce(Sum(field, filter=Q(payment_method=PaymentMethod.CASH)), ZERO),
                bank=Coalesce(Sum(field, filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), ZERO),
            )
        ):
            cash_map[r["m"]] = r["cash"]
            bank_map[r["m"]] = r["bank"]
        return cash_map, bank_map

    sp_cash, sp_bank = _by_month_cash_bank(_base(SupplierPayment), "amount_uzs")
    wp_cash, wp_bank = _by_month_cash_bank(_base(WorkerPayroll), "paid_amount_uzs")
    pe_cash, pe_bank = _by_month_cash_bank(_base(ProjectExpense), "amount_uzs")
    hpp_cash, hpp_bank = _by_month_cash_bank(_base(HousePurchasePayment), "amount_uzs")
    aa_cash, aa_bank = _by_month_cash_bank(_base(ApartmentAllowance), "amount_uzs")
    rev_cash, rev_bank = _by_month_cash_bank(_base(ProjectRevenue), "amount_uzs")
    deb_cash, deb_bank = _by_month_cash_bank(_base(DebtorPayment), "amount_uzs")
    ret_qs = _base(MaterialReturn)
    ret_cash = {
        r["m"]: r["s"]
        for r in ret_qs.filter(refund_method=ReturnRefundMethod.CASH_REFUND)
        .annotate(m=ExtractMonth("date"))
        .values("m")
        .annotate(s=Coalesce(Sum("total_uzs"), ZERO))
    }
    ret_bank = {
        r["m"]: r["s"]
        for r in ret_qs.filter(refund_method=ReturnRefundMethod.BANK_REFUND)
        .annotate(m=ExtractMonth("date"))
        .values("m")
        .annotate(s=Coalesce(Sum("total_uzs"), ZERO))
    }

    months = []
    tot_cash_exp = tot_bank_exp = tot_rev_cash = tot_rev_bank = ZERO
    for m in range(1, 13):
        c_exp = (
            sp_cash.get(m, ZERO)
            + wp_cash.get(m, ZERO)
            + pe_cash.get(m, ZERO)
            + hpp_cash.get(m, ZERO)
            + aa_cash.get(m, ZERO)
        )
        b_exp = (
            sp_bank.get(m, ZERO)
            + wp_bank.get(m, ZERO)
            + pe_bank.get(m, ZERO)
            + hpp_bank.get(m, ZERO)
            + aa_bank.get(m, ZERO)
        )
        t_exp = c_exp + b_exp
        r_c = rev_cash.get(m, ZERO) + deb_cash.get(m, ZERO) + ret_cash.get(m, ZERO)
        r_b = rev_bank.get(m, ZERO) + deb_bank.get(m, ZERO) + ret_bank.get(m, ZERO)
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
