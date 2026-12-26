import re
from decimal import Decimal
from django.db.models import Sum
from django.db.models.functions import Coalesce
from rest_framework import serializers
from apps.base import PaymentMethod
from apps.projects.models import ConstructionProject
from apps.finance.models import (
    ApartmentAllowance,
    Brigade,
    Debtor,
    DebtorPayment,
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


class SupplierPaymentSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    category_code = serializers.CharField(source="category.code", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = SupplierPayment
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "supplier",
            "supplier_name",
            "material_income",
            "category",
            "category_code",
            "category_name",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class BrigadeSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True, default="")
    project = serializers.PrimaryKeyRelatedField(
        queryset=ConstructionProject.objects.filter(is_cancelled=False),
        required=True,
        allow_null=False,
        error_messages={"required": "Brigada uchun loyihani tanlang.", "null": "Brigada uchun loyihani tanlang."},
    )

    class Meta:
        model = Brigade
        fields = ["id", "project", "project_name", "name", "leader_name", "phone", "specialty", "notes", "created_at"]
        read_only_fields = ["created_at"]

    def validate_name(self, value: str) -> str:
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Brigada nomi bo'sh bo'lmasligi kerak.")
        return name

    def validate(self, attrs):
        name = attrs.get("name", getattr(self.instance, "name", "")).strip()
        project = attrs.get("project", getattr(self.instance, "project", None))
        qs = Brigade.objects.filter(project=project, name__iexact=name, is_cancelled=False)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError({"name": "Bu loyihada ushbu nomdagi brigada allaqachon mavjud."})
        return attrs


class WorkerPayrollSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    brigade_name = serializers.CharField(source="brigade.name", read_only=True, default="")
    debt_uzs = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = WorkerPayroll
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "brigade",
            "brigade_name",
            "worker_or_brigade_name",
            "work_description",
            "accrued_amount_uzs",
            "paid_amount_uzs",
            "debt_uzs",
            "currency",
            "exchange_rate",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]
        extra_kwargs = {
            "worker_or_brigade_name": {"required": False, "allow_blank": True},
        }

    def validate(self, attrs):
        brigade = attrs.get("brigade", getattr(self.instance, "brigade", None))
        project = attrs.get("project", getattr(self.instance, "project", None))
        if brigade is not None and project is not None and brigade.project_id != project.id:
            raise serializers.ValidationError({"brigade": "Tanlangan brigada boshqa loyihaga tegishli."})
        name = (attrs.get("worker_or_brigade_name") or getattr(self.instance, "worker_or_brigade_name", "") or "").strip()
        if brigade is not None and (not name or "brigade" in attrs):
            attrs["worker_or_brigade_name"] = brigade.name
        elif not name:
            raise serializers.ValidationError({"worker_or_brigade_name": "Brigada yoki ishchi nomini tanlang."})
        else:
            attrs["worker_or_brigade_name"] = name
        return attrs

    def get_debt_uzs(self, obj):
        if obj.is_cancelled:
            return "0.00"
        return f"{(obj.accrued_amount_uzs - obj.paid_amount_uzs):.2f}"

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class ExpenseTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseType
        fields = ["id", "code", "name", "display_order", "is_system", "created_at"]
        read_only_fields = ["created_at"]

    def validate_code(self, value: str) -> str:
        code = re.sub(r"[^A-Z0-9_]", "_", value.strip().upper())
        if not code:
            raise serializers.ValidationError("Xarajat turi kodi bo'sh bo'lmasligi kerak.")
        if self.instance and self.instance.code != code and ProjectExpense.objects.filter(category=self.instance.code).exists():
            raise serializers.ValidationError("Ishlatilgan xarajat turining kodini o'zgartirib bo'lmaydi; nomini tahrirlang.")
        return code

    def validate_name(self, value: str) -> str:
        name = value.strip()
        if not name:
            raise serializers.ValidationError("Xarajat turi nomi bo'sh bo'lmasligi kerak.")
        return name


class ProjectExpenseSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    category = serializers.CharField(max_length=40, default=ExpenseCategory.EXTRA)
    category_display = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ProjectExpense
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "category",
            "category_display",
            "title",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_category_display(self, obj) -> str:
        et_map = self.context.get("expense_type_map")
        if et_map is None:
            et_map = dict(ExpenseType.objects.values_list("code", "name"))
            self.context["expense_type_map"] = et_map
        if obj.category in et_map:
            return et_map[obj.category]
        return dict(ExpenseCategory.choices).get(obj.category, obj.category)

    def validate_category(self, value: str) -> str:
        code = (value or "").strip().upper()
        active_codes = self.context.get("active_expense_codes")
        if active_codes is None:
            active_codes = set(ExpenseType.objects.filter(is_cancelled=False).values_list("code", flat=True))
            self.context["active_expense_codes"] = active_codes
        if code not in active_codes:
            raise serializers.ValidationError("Tanlangan xarajat turi topilmadi yoki faol emas.")
        return code

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class ProjectRevenueSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    source_type_display = serializers.CharField(source="get_source_type_display", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ProjectRevenue
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "source_type",
            "source_type_display",
            "payer_name",
            "apartment_info",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class HousePurchaseSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    paid_amount_uzs = serializers.DecimalField(
        max_digits=18, decimal_places=2, required=False, default=Decimal("0.00"), write_only=True
    )
    payment_method = serializers.ChoiceField(
        choices=PaymentMethod.choices, required=False, default=PaymentMethod.CASH, write_only=True
    )
    paid_uzs = serializers.SerializerMethodField()
    debt_uzs = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = HousePurchase
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "owner_name",
            "owner_phone",
            "house_address",
            "cadastral_number",
            "agreed_price",
            "currency",
            "exchange_rate",
            "agreed_price_uzs",
            "paid_amount_uzs",
            "payment_method",
            "paid_uzs",
            "debt_uzs",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "agreed_price_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def _get_paid(self, obj) -> Decimal:
        annotated = getattr(obj, "paid_uzs_agg", None)
        if annotated is not None:
            return annotated
        cached = getattr(obj, "_cached_paid_uzs", None)
        if cached is not None:
            return cached
        paid = obj.payments.filter(is_cancelled=False).aggregate(
            total=Coalesce(Sum("amount_uzs"), Decimal("0.00"))
        )["total"]
        obj._cached_paid_uzs = paid
        return paid

    def get_paid_uzs(self, obj):
        return f"{self._get_paid(obj):.2f}"

    def get_debt_uzs(self, obj):
        if obj.is_cancelled:
            return "0.00"
        return f"{(obj.agreed_price_uzs - self._get_paid(obj)):.2f}"

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class HousePurchasePaymentSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    owner_name = serializers.CharField(source="house_purchase.owner_name", read_only=True)
    house_address = serializers.CharField(source="house_purchase.house_address", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = HousePurchasePayment
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "house_purchase",
            "owner_name",
            "house_address",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "project", "amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class ApartmentAllowanceSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    house_label = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ApartmentAllowance
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "house_purchase",
            "house_label",
            "recipient_name",
            "recipient_phone",
            "period_month",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["doc_group", "amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]
        extra_kwargs = {
            "recipient_name": {"required": False, "allow_blank": True},
        }

    def get_house_label(self, obj):
        if not obj.house_purchase:
            return ""
        return f"{obj.house_purchase.owner_name} — {obj.house_purchase.house_address}"

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class DirectorCashFlowSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    direction_display = serializers.CharField(source="get_direction_display", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DirectorCashFlow
        fields = [
            "id",
            "project",
            "project_name",
            "director_user",
            "director_name",
            "direction",
            "direction_display",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]
        extra_kwargs = {"director_name": {"required": False, "allow_blank": True}}

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class DebtorSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    paid_uzs = serializers.SerializerMethodField()
    debt_uzs = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Debtor
        fields = [
            "id",
            "project",
            "project_name",
            "debtor_name",
            "phone",
            "reason",
            "total_debt",
            "currency",
            "exchange_rate",
            "total_debt_uzs",
            "paid_uzs",
            "debt_uzs",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["total_debt_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def _get_paid(self, obj) -> Decimal:
        annotated = getattr(obj, "paid_uzs_agg", None)
        if annotated is not None:
            return annotated
        cached = getattr(obj, "_cached_paid_uzs", None)
        if cached is not None:
            return cached
        paid = obj.payments.filter(is_cancelled=False).aggregate(
            total=Coalesce(Sum("amount_uzs"), Decimal("0.00"))
        )["total"]
        obj._cached_paid_uzs = paid
        return paid

    def get_paid_uzs(self, obj):
        return f"{self._get_paid(obj):.2f}"

    def get_debt_uzs(self, obj):
        if obj.is_cancelled:
            return "0.00"
        return f"{(obj.total_debt_uzs - self._get_paid(obj)):.2f}"

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class DebtorPaymentSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    debtor_name = serializers.CharField(source="debtor.debtor_name", read_only=True)
    debtor_reason = serializers.CharField(source="debtor.reason", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DebtorPayment
        fields = [
            "id",
            "project",
            "project_name",
            "debtor",
            "debtor_name",
            "debtor_reason",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["project", "amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class OpeningSupplierDebtSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = OpeningSupplierDebt
        fields = [
            "id",
            "project",
            "project_name",
            "supplier",
            "supplier_name",
            "category",
            "category_name",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""
