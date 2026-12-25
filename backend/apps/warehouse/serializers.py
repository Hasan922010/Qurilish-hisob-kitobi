from decimal import Decimal
from django.db.models import Sum
from django.db.models.functions import Coalesce
from rest_framework import serializers
from apps.warehouse.models import (
    DOC_REL_MAP,
    DocumentGroup,
    InventoryAudit,
    Material,
    MaterialCategory,
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ProjectStock,
    Supplier,
)


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = ["id", "name", "phone", "inn", "contact_person", "notes", "created_at"]
        read_only_fields = ["created_at"]


class MaterialCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = MaterialCategory
        fields = ["id", "code", "name", "unit_label", "secondary_unit_label", "display_order", "is_system"]


class MaterialSerializer(serializers.ModelSerializer):
    category_code = serializers.CharField(source="category.code", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = Material
        fields = [
            "id",
            "category",
            "category_code",
            "category_name",
            "name",
            "unit",
            "secondary_unit",
            "secondary_per_unit",
            "specs",
            "standard_length_m",
            "min_stock_alert",
        ]


def _validate_movement_input(attrs: dict, with_price: bool = False, instance=None) -> dict:
    if instance is not None:
        return attrs
    input_unit = (attrs.get("input_unit") or "").strip()
    if input_unit:
        if attrs.get("input_quantity") is None and attrs.get("quantity") is None:
            raise serializers.ValidationError({"input_quantity": "Miqdor kiritilishi shart."})
        if with_price and attrs.get("input_unit_price") is None and attrs.get("unit_price") is None:
            raise serializers.ValidationError({"input_unit_price": "Birlik narxi kiritilishi shart."})
    else:
        if attrs.get("quantity") is None:
            raise serializers.ValidationError({"quantity": "Miqdor kiritilishi shart."})
        if with_price and attrs.get("unit_price") is None:
            raise serializers.ValidationError({"unit_price": "Birlik narxi kiritilishi shart."})
    return attrs


class MaterialIncomeSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    material_secondary_unit = serializers.CharField(source="material.secondary_unit", read_only=True)
    category_code = serializers.CharField(source="material.category.code", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    created_by_name = serializers.SerializerMethodField()
    total_paid_uzs = serializers.SerializerMethodField()
    debt_uzs = serializers.SerializerMethodField()
    total_meters = serializers.SerializerMethodField()

    class Meta:
        model = MaterialIncome
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "material",
            "material_name",
            "material_unit",
            "material_secondary_unit",
            "category_code",
            "supplier",
            "supplier_name",
            "quantity",
            "secondary_quantity",
            "input_unit",
            "input_quantity",
            "input_unit_price",
            "size_spec",
            "total_meters",
            "unit_price",
            "currency",
            "exchange_rate",
            "total_price_uzs",
            "paid_amount_uzs",
            "total_paid_uzs",
            "debt_uzs",
            "payment_method",
            "invoice_number",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = [
            "doc_group",
            "total_price_uzs",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
        ]
        extra_kwargs = {
            "quantity": {"required": False},
            "unit_price": {"required": False},
        }

    def validate(self, attrs):
        return _validate_movement_input(attrs, with_price=True, instance=self.instance)

    def get_created_by_name(self, obj):
        if not obj.created_by:
            return ""
        return obj.created_by.full_name or obj.created_by.username

    def _get_paid_decimal(self, obj) -> Decimal:
        if obj.is_cancelled:
            return Decimal("0.00")
        if hasattr(obj, "linked_paid_uzs") and obj.linked_paid_uzs is not None:
            return obj.linked_paid_uzs
        cached = getattr(obj, "_cached_paid_uzs", None)
        if cached is not None:
            return cached
        paid = obj.payments.filter(is_cancelled=False).aggregate(
            s=Coalesce(Sum("amount_uzs"), Decimal("0.00"))
        )["s"]
        obj._cached_paid_uzs = paid
        return paid

    def get_total_paid_uzs(self, obj):
        return f"{self._get_paid_decimal(obj):.2f}"

    def get_debt_uzs(self, obj):
        if obj.is_cancelled:
            return "0.00"
        paid = self._get_paid_decimal(obj)
        return f"{(obj.total_price_uzs - paid):.2f}"

    def get_total_meters(self, obj):
        if obj.material.category.code != "PLITA":
            return None
        from apps.warehouse.calculator import extract_plita_length_m

        len_m = extract_plita_length_m(obj.size_spec, obj.material.standard_length_m, obj.material.name)
        if len_m <= 0:
            return None
        return f"{(obj.quantity * len_m):.2f}"


class MaterialExpenseSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    material_secondary_unit = serializers.CharField(source="material.secondary_unit", read_only=True)
    category_code = serializers.CharField(source="material.category.code", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = MaterialExpense
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "project",
            "project_name",
            "material",
            "material_name",
            "material_unit",
            "material_secondary_unit",
            "category_code",
            "quantity",
            "secondary_quantity",
            "input_unit",
            "input_quantity",
            "unit_cost_snapshot",
            "total_cost_uzs",
            "block_or_floor",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = [
            "doc_group",
            "unit_cost_snapshot",
            "total_cost_uzs",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
        ]
        extra_kwargs = {"quantity": {"required": False}}

    def validate(self, attrs):
        return _validate_movement_input(attrs, with_price=False, instance=self.instance)

    def get_created_by_name(self, obj):
        if not obj.created_by:
            return ""
        return obj.created_by.full_name or obj.created_by.username


class MaterialTransferSerializer(serializers.ModelSerializer):
    doc_number = serializers.CharField(source="doc_group.doc_number", read_only=True, default="")
    doc_status = serializers.CharField(source="doc_group.status", read_only=True, default="")
    from_project_name = serializers.CharField(source="from_project.name", read_only=True)
    to_project_name = serializers.CharField(source="to_project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    material_secondary_unit = serializers.CharField(source="material.secondary_unit", read_only=True)
    category_code = serializers.CharField(source="material.category.code", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = MaterialTransfer
        fields = [
            "id",
            "doc_group",
            "doc_number",
            "doc_status",
            "from_project",
            "from_project_name",
            "to_project",
            "to_project_name",
            "material",
            "material_name",
            "material_unit",
            "material_secondary_unit",
            "category_code",
            "quantity",
            "secondary_quantity",
            "input_unit",
            "input_quantity",
            "unit_cost_snapshot",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = [
            "doc_group",
            "unit_cost_snapshot",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
        ]
        extra_kwargs = {"quantity": {"required": False}}

    def validate(self, attrs):
        return _validate_movement_input(attrs, with_price=False, instance=self.instance)

    def get_created_by_name(self, obj):
        if not obj.created_by:
            return ""
        return obj.created_by.full_name or obj.created_by.username


class ProjectStockSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    material_secondary_unit = serializers.CharField(source="material.secondary_unit", read_only=True)
    category_code = serializers.CharField(source="material.category.code", read_only=True)
    min_stock_alert = serializers.DecimalField(
        source="material.min_stock_alert", max_digits=18, decimal_places=2, read_only=True
    )
    is_low_stock = serializers.SerializerMethodField()

    class Meta:
        model = ProjectStock
        fields = [
            "id",
            "project",
            "project_name",
            "material",
            "material_name",
            "material_unit",
            "material_secondary_unit",
            "category_code",
            "quantity_remaining",
            "secondary_remaining",
            "average_unit_price_uzs",
            "total_value_uzs",
            "min_stock_alert",
            "is_low_stock",
            "updated_at",
        ]

    def get_is_low_stock(self, obj):
        return obj.material.min_stock_alert > 0 and obj.quantity_remaining <= obj.material.min_stock_alert


class CancelReasonSerializer(serializers.Serializer):
    cancel_reason = serializers.CharField(min_length=3, max_length=500)


class OpeningStockSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    material_secondary_unit = serializers.CharField(source="material.secondary_unit", read_only=True)
    category_code = serializers.CharField(source="material.category.code", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = OpeningStock
        fields = [
            "id",
            "project",
            "project_name",
            "material",
            "material_name",
            "material_unit",
            "material_secondary_unit",
            "category_code",
            "quantity",
            "secondary_quantity",
            "input_unit",
            "input_quantity",
            "unit_price_uzs",
            "total_value_uzs",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["total_value_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]
        extra_kwargs = {"quantity": {"required": False}}

    def validate(self, attrs):
        return _validate_movement_input(attrs, with_price=False, instance=self.instance)

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class DocumentGroupSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True, default="")
    secondary_project_name = serializers.CharField(source="secondary_project.name", read_only=True, default="")
    created_by_name = serializers.SerializerMethodField()
    rows_count = serializers.SerializerMethodField()

    class Meta:
        model = DocumentGroup
        fields = [
            "id",
            "doc_type",
            "doc_number",
            "status",
            "project",
            "project_name",
            "secondary_project",
            "secondary_project_name",
            "date",
            "notes",
            "header_payload",
            "rows_payload",
            "rows_count",
            "total_sum_uzs",
            "items_summary",
            "is_cancelled",
            "cancel_reason",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = [
            "is_cancelled",
            "cancel_reason",
            "created_at",
        ]

    _REL_MAP = DOC_REL_MAP

    def validate_rows_payload(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Qatorlar ro'yxat ko'rinishida bo'lishi kerak.")
        if len(value) > 500:
            raise serializers.ValidationError("Bitta hujjatda maksimal 500 ta qator bo'lishi mumkin.")
        for row in value:
            if not isinstance(row, dict):
                raise serializers.ValidationError("Har bir qator obyekt ko'rinishida bo'lishi kerak.")
        return value

    def _active_children(self, obj):
        cached = getattr(obj, "_cached_active_children", None)
        if cached is not None:
            return cached
        rel = self._REL_MAP.get(obj.doc_type)
        if not rel:
            return []
        all_rows = list(getattr(obj, rel).all())
        res = all_rows if obj.is_cancelled else [r for r in all_rows if not r.is_cancelled]
        obj._cached_active_children = res
        return res

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""

    def get_rows_count(self, obj):
        if obj.status != "DRAFT":
            children = self._active_children(obj)
            return len(children) if obj.is_cancelled is False else len(obj.rows_payload or [])
        return len(obj.rows_payload or [])

    total_sum_uzs = serializers.SerializerMethodField()
    items_summary = serializers.SerializerMethodField()

    def get_total_sum_uzs(self, obj):
        total = Decimal("0.00")
        children = self._active_children(obj) if obj.status != "DRAFT" else []
        if children:
            for c in children:
                if obj.doc_type == "INCOME":
                    total += c.total_price_uzs
                elif obj.doc_type == "EXPENSE":
                    total += c.total_cost_uzs
                elif obj.doc_type == "TRANSFER":
                    total += (c.quantity * c.unit_cost_snapshot).quantize(Decimal("0.01"))
                elif obj.doc_type == "PAYROLL":
                    total += c.paid_amount_uzs or c.accrued_amount_uzs
                elif obj.doc_type == "HOUSE_PURCHASE":
                    total += c.agreed_price_uzs
                else:
                    total += c.amount_uzs
            return f"{total:.2f}"
        if obj.status != "DRAFT" and not obj.is_cancelled:
            return "0.00"
        rate = Decimal(str((obj.header_payload or {}).get("exchange_rate") or "1"))
        cur = (obj.header_payload or {}).get("currency") or "UZS"
        for r in obj.rows_payload or []:
            row_cur = r.get("currency") or cur
            row_mul = Decimal("1.00") if row_cur == "UZS" else Decimal(str(r.get("exchange_rate") or rate or "1"))
            if obj.doc_type == "INCOME":
                q = Decimal(str(r.get("input_quantity") or r.get("quantity") or 0))
                p = Decimal(str(r.get("input_unit_price") or r.get("unit_price") or 0))
                total += q * p * row_mul
            elif obj.doc_type == "PAYROLL":
                paid_val = Decimal(str(r.get("paid_amount_uzs") or 0))
                acc_val = Decimal(str(r.get("accrued_amount_uzs") or 0))
                total += (paid_val or acc_val) * row_mul
            elif obj.doc_type == "HOUSE_PURCHASE":
                total += Decimal(str(r.get("agreed_price") or 0)) * row_mul
            else:
                total += Decimal(str(r.get("amount") or 0)) * row_mul
        return f"{total:.2f}"

    def get_items_summary(self, obj):
        children = self._active_children(obj) if obj.status != "DRAFT" else []
        names: list[str] = []
        if children:
            for c in children[:3]:
                if obj.doc_type in ("INCOME", "EXPENSE", "TRANSFER"):
                    lbl = c.material.name
                    if obj.doc_type == "INCOME" and c.supplier_id:
                        lbl = f"{c.supplier.name}: {lbl}"
                elif obj.doc_type == "PAYMENT":
                    lbl = c.supplier.name
                elif obj.doc_type == "PAYROLL":
                    lbl = c.worker_or_brigade_name
                elif obj.doc_type == "EXTRA":
                    lbl = c.title
                elif obj.doc_type == "HOUSE_PURCHASE":
                    lbl = f"{c.owner_name} ({c.house_address})"
                elif obj.doc_type == "HOUSE_PAYMENT":
                    lbl = c.house_purchase.owner_name
                elif obj.doc_type == "ALLOWANCE":
                    lbl = f"{c.recipient_name} ({c.period_month})" if c.period_month else c.recipient_name
                else:
                    lbl = c.payer_name
                if lbl and lbl not in names:
                    names.append(lbl)
            extra = len(children) - len(names)
            return ", ".join(names) + (f" (+{extra})" if extra > 0 else "")
        if obj.status != "DRAFT" and not obj.is_cancelled:
            return "Barcha qatorlar bekor qilingan"
        return obj.notes or f"{len(obj.rows_payload or [])} qator"


class MaterialReturnSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = MaterialReturn
        fields = [
            "id",
            "project",
            "project_name",
            "material",
            "material_name",
            "material_unit",
            "supplier",
            "supplier_name",
            "quantity",
            "secondary_quantity",
            "unit_price_uzs",
            "total_uzs",
            "refund_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["total_uzs", "is_cancelled", "cancel_reason", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class InventoryAuditSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    material_name = serializers.CharField(source="material.name", read_only=True)
    material_unit = serializers.CharField(source="material.unit", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = InventoryAudit
        fields = [
            "id",
            "project",
            "project_name",
            "material",
            "material_name",
            "material_unit",
            "system_quantity",
            "actual_quantity",
            "difference_quantity",
            "unit_cost_snapshot",
            "difference_value_uzs",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = [
            "system_quantity",
            "difference_quantity",
            "unit_cost_snapshot",
            "difference_value_uzs",
            "is_cancelled",
            "cancel_reason",
            "created_at",
        ]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""
