from decimal import Decimal
from django.core.validators import MinValueValidator
from django.db import models
from apps.base import Currency, PaymentMethod, TrackedModel, quantize_money


class Supplier(TrackedModel):
    name = models.CharField(max_length=200, db_index=True)
    phone = models.CharField(max_length=32, blank=True, default="")
    inn = models.CharField(max_length=32, blank=True, default="")
    contact_person = models.CharField(max_length=150, blank=True, default="")
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class MaterialCategory(TrackedModel):
    code = models.CharField(max_length=32, unique=True, db_index=True)
    name = models.CharField(max_length=120)
    unit_label = models.CharField(max_length=40, default="dona")
    secondary_unit_label = models.CharField(max_length=40, blank=True, default="")
    display_order = models.PositiveSmallIntegerField(default=100)
    is_system = models.BooleanField(default=True)

    class Meta:
        ordering = ["display_order", "id"]

    def __str__(self) -> str:
        return f"{self.code} — {self.name}"


class Material(TrackedModel):
    category = models.ForeignKey(
        MaterialCategory,
        on_delete=models.PROTECT,
        related_name="materials",
    )
    name = models.CharField(max_length=150)
    unit = models.CharField(max_length=40)
    secondary_unit = models.CharField(max_length=40, blank=True, default="")
    secondary_per_unit = models.DecimalField(
        max_digits=14,
        decimal_places=6,
        default=Decimal("0.000000"),
        validators=[MinValueValidator(Decimal("0.000000"))],
    )
    specs = models.CharField(max_length=255, blank=True, default="")
    standard_length_m = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        default=Decimal("0.000"),
        validators=[MinValueValidator(Decimal("0.000"))],
    )
    min_stock_alert = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )

    class Meta:
        ordering = ["category__display_order", "name"]
        unique_together = ("category", "name")
        indexes = [
            models.Index(
                fields=["category", "name"],
                condition=models.Q(is_cancelled=False),
                name="wh_mat_active_cat_name_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.unit})"


class DocumentStatus(models.TextChoices):
    DRAFT = "DRAFT", "Qoralama"
    POSTED = "POSTED", "O'tkazilgan"
    CANCELLED = "CANCELLED", "Bekor qilingan"


class DocumentType(models.TextChoices):
    INCOME = "INCOME", "Kirim"
    EXPENSE = "EXPENSE", "Sarf"
    TRANSFER = "TRANSFER", "Ko'chirish"
    PAYMENT = "PAYMENT", "To'lov"
    PAYROLL = "PAYROLL", "Ish haqi"
    EXTRA = "EXTRA", "Xarajat"
    REVENUE = "REVENUE", "Pul yig'imi"
    HOUSE_PURCHASE = "HOUSE_PURCHASE", "Sotib olingan uy"
    HOUSE_PAYMENT = "HOUSE_PAYMENT", "Uy to'lovi"
    ALLOWANCE = "ALLOWANCE", "Kvartira puli"


DOC_TYPE_PREFIXES = {
    DocumentType.INCOME: "KR",
    DocumentType.EXPENSE: "SF",
    DocumentType.TRANSFER: "KC",
    DocumentType.PAYMENT: "TL",
    DocumentType.PAYROLL: "IH",
    DocumentType.EXTRA: "XR",
    DocumentType.REVENUE: "PY",
    DocumentType.HOUSE_PURCHASE: "UP",
    DocumentType.HOUSE_PAYMENT: "UT",
    DocumentType.ALLOWANCE: "KP",
}

DOC_REL_MAP = {
    DocumentType.INCOME: "incomes",
    DocumentType.EXPENSE: "expenses",
    DocumentType.TRANSFER: "transfers",
    DocumentType.PAYMENT: "supplier_payments",
    DocumentType.PAYROLL: "payrolls",
    DocumentType.EXTRA: "project_expenses",
    DocumentType.REVENUE: "project_revenues",
    DocumentType.HOUSE_PURCHASE: "house_purchases",
    DocumentType.HOUSE_PAYMENT: "house_payments",
    DocumentType.ALLOWANCE: "apartment_allowances",
}


class DocumentGroup(TrackedModel):
    """1C hujjat sarlavhasi (ko'p qatorli hujjat, qoralama/o'tkazish va ketma-ket raqamlash)."""

    doc_type = models.CharField(max_length=20, choices=DocumentType.choices, db_index=True)
    doc_number = models.CharField(max_length=40, unique=True, db_index=True)
    status = models.CharField(
        max_length=16,
        choices=DocumentStatus.choices,
        default=DocumentStatus.POSTED,
        db_index=True,
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="document_groups",
    )
    secondary_project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="incoming_document_groups",
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")
    header_payload = models.JSONField(default=dict, blank=True)
    rows_payload = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["doc_type", "status", "is_cancelled"]),
            models.Index(fields=["doc_type", "date", "is_cancelled"]),
            models.Index(
                fields=["doc_type", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_doc_active_type_order_idx",
            ),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_doc_active_order_idx",
            ),
            models.Index(
                fields=["project", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_doc_active_proj_ord_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.doc_number} ({self.get_doc_type_display()} — {self.get_status_display()})"


class MaterialIncome(TrackedModel):
    doc_group = models.ForeignKey(
        DocumentGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="incomes",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="material_incomes",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="incomes",
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name="incomes",
    )
    quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    secondary_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    input_unit = models.CharField(max_length=40, blank=True, default="")
    input_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    input_unit_price = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    size_spec = models.CharField(max_length=64, blank=True, default="")
    unit_price = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    total_price_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    paid_amount_uzs = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.BANK_TRANSFER,
    )
    invoice_number = models.CharField(max_length=80, blank=True, default="")
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["material", "is_cancelled"]),
            models.Index(fields=["supplier", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_inc_active_order_idx",
            ),
            models.Index(
                fields=["project", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_inc_active_proj_ord_idx",
            ),
            models.Index(
                fields=["created_by", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_inc_active_user_ord_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        if self.input_unit and self.input_quantity is not None and self.input_unit_price is not None:
            self.total_price_uzs = quantize_money(self.input_quantity * self.input_unit_price * self.exchange_rate)
        else:
            self.total_price_uzs = quantize_money(self.quantity * self.unit_price * self.exchange_rate)
        super().save(*args, **kwargs)


class MaterialExpense(TrackedModel):
    doc_group = models.ForeignKey(
        DocumentGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expenses",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="material_expenses",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="expenses",
    )
    quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    secondary_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    input_unit = models.CharField(max_length=40, blank=True, default="")
    input_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    unit_cost_snapshot = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    total_cost_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    block_or_floor = models.CharField(max_length=120, blank=True, default="")
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["material", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_exp_active_order_idx",
            ),
            models.Index(
                fields=["project", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_exp_active_proj_ord_idx",
            ),
            models.Index(
                fields=["created_by", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_exp_active_user_ord_idx",
            ),
        ]


class MaterialTransfer(TrackedModel):
    doc_group = models.ForeignKey(
        DocumentGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transfers",
    )
    from_project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="transfers_out",
    )
    to_project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="transfers_in",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="transfers",
    )
    quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    secondary_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    input_unit = models.CharField(max_length=40, blank=True, default="")
    input_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    unit_cost_snapshot = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["from_project", "is_cancelled"]),
            models.Index(fields=["to_project", "is_cancelled"]),
            models.Index(fields=["from_project", "date", "is_cancelled"], name="wh_trf_from_date_idx"),
            models.Index(fields=["to_project", "date", "is_cancelled"], name="wh_trf_to_date_idx"),
            models.Index(fields=["material", "is_cancelled"], name="wh_trf_mat_active_idx"),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_trf_active_order_idx",
            ),
        ]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(from_project=models.F("to_project")),
                name="wh_trf_diff_projects_chk",
            ),
            models.CheckConstraint(
                condition=models.Q(quantity__gt=Decimal("0.00")),
                name="wh_trf_qty_pos_chk",
            ),
        ]


class ProjectStock(models.Model):
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="stocks",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="stocks",
    )
    quantity_remaining = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    secondary_remaining = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    average_unit_price_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    total_value_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("project", "material")
        ordering = ["project_id", "material__category__display_order", "material__name"]
        indexes = [
            models.Index(
                fields=["material"],
                condition=models.Q(quantity_remaining__gt=Decimal("0.00")),
                name="wh_stk_mat_pos_idx",
            ),
        ]
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity_remaining__gte=Decimal("0.00")), name="wh_stk_qty_nonneg_chk"),
            models.CheckConstraint(condition=models.Q(secondary_remaining__gte=Decimal("0.00")), name="wh_stk_sec_nonneg_chk"),
            models.CheckConstraint(condition=models.Q(average_unit_price_uzs__gte=Decimal("0.00")), name="wh_stk_price_nonneg_chk"),
            models.CheckConstraint(condition=models.Q(total_value_uzs__gte=Decimal("0.00")), name="wh_stk_val_nonneg_chk"),
        ]

    def __str__(self) -> str:
        return f"{self.project.code} | {self.material.name}: {self.quantity_remaining}"


class OpeningStock(TrackedModel):
    """Daftardagi ombor boshlang'ich qoldig'i (kassa va yetkazib beruvchi qarziga ta'sir qilmaydi)."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="opening_stocks",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="opening_stocks",
    )
    quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    secondary_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    input_unit = models.CharField(max_length=40, blank=True, default="")
    input_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    unit_price_uzs = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    total_value_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["material", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_opn_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        self.unit_price_uzs = quantize_money(self.unit_price_uzs)
        self.total_value_uzs = quantize_money(self.quantity * self.unit_price_uzs)
        super().save(*args, **kwargs)


class ReturnRefundMethod(models.TextChoices):
    DEBT_REDUCTION = "DEBT_REDUCTION", "Yetkazib beruvchi qarzidan ayirish"
    CASH_REFUND = "CASH_REFUND", "Kassaga naqd qaytarish"
    BANK_REFUND = "BANK_REFUND", "Shotga qaytarish"


class MaterialReturn(TrackedModel):
    """Yetkazib beruvchiga qisman yoki to'liq mahsulot qaytarish (Vozvrat)."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="material_returns",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="returns",
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name="returns",
    )
    quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    secondary_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    unit_price_uzs = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    total_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    refund_method = models.CharField(
        max_length=24,
        choices=ReturnRefundMethod.choices,
        default=ReturnRefundMethod.DEBT_REDUCTION,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["supplier", "is_cancelled"]),
            models.Index(fields=["material", "is_cancelled"], name="wh_ret_mat_active_idx"),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_ret_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        self.unit_price_uzs = quantize_money(self.unit_price_uzs)
        if self.total_uzs is None or self.total_uzs <= Decimal("0.00"):
            self.total_uzs = quantize_money(self.quantity * self.unit_price_uzs)
        else:
            self.total_uzs = quantize_money(self.total_uzs)
        super().save(*args, **kwargs)


class InventoryAudit(TrackedModel):
    """Ombor inventarizatsiyasi (haqiqiy qoldiq va tizim qoldig'i farqini muvofiqlashtirish)."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="inventory_audits",
    )
    material = models.ForeignKey(
        Material,
        on_delete=models.PROTECT,
        related_name="audits",
    )
    system_quantity = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    actual_quantity = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    difference_quantity = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    unit_cost_snapshot = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    difference_value_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["material", "is_cancelled"], name="wh_aud_mat_active_idx"),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="wh_aud_active_order_idx",
            ),
        ]
