from decimal import Decimal
from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from apps.base import Currency, PaymentMethod, TrackedModel, quantize_money


def _quantize_uzs_fields(instance, source_field: str = "amount", target_field: str = "amount_uzs"):
    rate = Decimal("1.00") if instance.currency == Currency.UZS else instance.exchange_rate
    instance.exchange_rate = quantize_money(rate)
    setattr(instance, target_field, quantize_money(getattr(instance, source_field) * instance.exchange_rate))


class ExpenseCategory(models.TextChoices):
    EXTRA = "EXTRA", "Qo'shimcha xarajatlar"
    MACHINERY = "MACHINERY", "Texnika"
    LOGISTICS = "LOGISTICS", "Transport"
    UTILITIES = "UTILITIES", "Kommunal"
    OTHER = "OTHER", "Boshqa"


class ExpenseType(TrackedModel):
    code = models.CharField(max_length=40, unique=True, db_index=True)
    name = models.CharField(max_length=120)
    display_order = models.PositiveIntegerField(default=100)
    is_system = models.BooleanField(default=False)

    class Meta:
        ordering = ["display_order", "id"]

    def __str__(self) -> str:
        return f"{self.code} — {self.name}"


class RevenueSourceType(models.TextChoices):
    APARTMENT_SALE = "APARTMENT_SALE", "Kvartira sotish"
    INVESTOR = "INVESTOR", "Investor ulushi"
    LOAN = "LOAN", "Qarz / Kredit"
    OPENING_BALANCE = "OPENING_BALANCE", "Boshlang'ich qoldiq"
    OTHER = "OTHER", "Boshqa tushum"


class DirectorCashDirection(models.TextChoices):
    TAKE = "TAKE", "Kassadan oldi"
    RETURN = "RETURN", "Kassaga qaytardi"


class SupplierPayment(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="supplier_payments",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="supplier_payments",
    )
    supplier = models.ForeignKey(
        "warehouse.Supplier",
        on_delete=models.PROTECT,
        related_name="payments",
    )
    material_income = models.ForeignKey(
        "warehouse.MaterialIncome",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="payments",
    )
    category = models.ForeignKey(
        "warehouse.MaterialCategory",
        on_delete=models.PROTECT,
        related_name="supplier_payments",
    )
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.BANK_TRANSFER,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "category", "is_cancelled"]),
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["material_income"],
                condition=models.Q(is_cancelled=False, material_income__isnull=False),
                name="fin_sp_active_income_idx",
            ),
            models.Index(
                fields=["supplier", "date"],
                condition=models.Q(is_cancelled=False),
                name="fin_sp_active_sup_date_idx",
            ),
            models.Index(
                fields=["project", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_sp_active_proj_ord_idx",
            ),
            models.Index(
                fields=["created_by", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_sp_active_user_ord_idx",
            ),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_sp_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        self.amount_uzs = quantize_money(self.amount * self.exchange_rate)
        super().save(*args, **kwargs)


class Brigade(TrackedModel):
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="brigades",
    )
    name = models.CharField(max_length=200, db_index=True)
    leader_name = models.CharField(max_length=150, blank=True, default="")
    phone = models.CharField(max_length=32, blank=True, default="")
    specialty = models.CharField(max_length=150, blank=True, default="")
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["name", "id"]
        indexes = [models.Index(fields=["project", "is_cancelled"], name="fin_br_proj_active_idx")]

    def __str__(self) -> str:
        return self.name


class WorkerPayroll(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payrolls",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="worker_payrolls",
    )
    brigade = models.ForeignKey(
        Brigade,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="payrolls",
    )
    worker_or_brigade_name = models.CharField(max_length=200)
    work_description = models.CharField(max_length=300, blank=True, default="")
    accrued_amount_uzs = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    paid_amount_uzs = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_wp_active_order_idx",
            ),
            models.Index(
                fields=["brigade", "project"],
                condition=models.Q(is_cancelled=False),
                name="fin_wp_active_brigade_idx",
            ),
        ]


class ProjectExpense(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="project_expenses",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="expenses",
    )
    category = models.CharField(
        max_length=40,
        default=ExpenseCategory.EXTRA,
        db_index=True,
    )
    title = models.CharField(max_length=200)
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["category", "is_cancelled"], name="fin_pe_cat_active_idx"),
            models.Index(
                fields=["project", "category", "date"],
                condition=models.Q(is_cancelled=False),
                name="fin_pe_proj_cat_date_idx",
            ),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["project", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_pe_active_proj_ord_idx",
            ),
            models.Index(
                fields=["created_by", "-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_pe_active_user_ord_idx",
            ),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_pe_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        self.amount_uzs = quantize_money(self.amount * self.exchange_rate)
        super().save(*args, **kwargs)


class ProjectRevenue(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="project_revenues",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="revenues",
    )
    source_type = models.CharField(
        max_length=24,
        choices=RevenueSourceType.choices,
        default=RevenueSourceType.APARTMENT_SALE,
        db_index=True,
    )
    payer_name = models.CharField(max_length=200)
    apartment_info = models.CharField(max_length=150, blank=True, default="")
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_pr_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        self.amount_uzs = quantize_money(self.amount * self.exchange_rate)
        super().save(*args, **kwargs)


class HousePurchase(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="house_purchases",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="house_purchases",
    )
    owner_name = models.CharField(max_length=200)
    owner_phone = models.CharField(max_length=32, blank=True, default="")
    house_address = models.CharField(max_length=300)
    cadastral_number = models.CharField(max_length=80, blank=True, default="")
    agreed_price = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    agreed_price_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "is_cancelled"]),
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_hp_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        self.agreed_price_uzs = quantize_money(self.agreed_price * self.exchange_rate)
        super().save(*args, **kwargs)


class HousePurchasePayment(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="house_payments",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="house_purchase_payments",
    )
    house_purchase = models.ForeignKey(
        HousePurchase,
        on_delete=models.PROTECT,
        related_name="payments",
    )
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["house_purchase", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_hpp_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        self.amount_uzs = quantize_money(self.amount * self.exchange_rate)
        super().save(*args, **kwargs)


class ApartmentAllowance(TrackedModel):
    doc_group = models.ForeignKey(
        "warehouse.DocumentGroup",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="apartment_allowances",
    )
    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="apartment_allowances",
    )
    house_purchase = models.ForeignKey(
        HousePurchase,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="apartment_allowances",
    )
    recipient_name = models.CharField(max_length=200)
    recipient_phone = models.CharField(max_length=32, blank=True, default="")
    period_month = models.CharField(max_length=7, blank=True, default="", db_index=True)
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["project", "period_month", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_aa_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        rate = Decimal("1.00") if self.currency == Currency.UZS else self.exchange_rate
        self.exchange_rate = quantize_money(rate)
        self.amount_uzs = quantize_money(self.amount * self.exchange_rate)
        super().save(*args, **kwargs)


class DirectorCashFlow(TrackedModel):
    """Boshliqlarning kassadan pul olishi va keyin qaytarishi (operatsion xarajat/tushumga kirmaydi)."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="director_cash_flows",
    )
    director_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="director_cash_flows",
    )
    director_name = models.CharField(max_length=200, db_index=True)
    direction = models.CharField(
        max_length=10,
        choices=DirectorCashDirection.choices,
        default=DirectorCashDirection.TAKE,
        db_index=True,
    )
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "direction", "is_cancelled"]),
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_dcf_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        _quantize_uzs_fields(self)
        super().save(*args, **kwargs)


class Debtor(TrackedModel):
    """Bizga qarzdorlar (daftardagi eski qarzlar va boshqa debitor qarzdorlik)."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="debtors",
    )
    debtor_name = models.CharField(max_length=200, db_index=True)
    phone = models.CharField(max_length=32, blank=True, default="")
    reason = models.CharField(max_length=250, blank=True, default="")
    total_debt = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    total_debt_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "is_cancelled"]),
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_deb_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        _quantize_uzs_fields(self, source_field="total_debt", target_field="total_debt_uzs")
        super().save(*args, **kwargs)


class DebtorPayment(TrackedModel):
    """Qarzdor tomonidan qaytarilgan to'lov (kassani oshiradi, qarzni kamaytiradi)."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="debtor_payments",
    )
    debtor = models.ForeignKey(
        Debtor,
        on_delete=models.PROTECT,
        related_name="payments",
    )
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
        db_index=True,
    )
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["debtor", "is_cancelled"]),
            models.Index(fields=["payment_method", "is_cancelled"]),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_dp_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        _quantize_uzs_fields(self)
        super().save(*args, **kwargs)


class OpeningSupplierDebt(TrackedModel):
    """Daftardagi yetkazib beruvchilarga tovarsiz boshlang'ich qarz."""

    project = models.ForeignKey(
        "projects.ConstructionProject",
        on_delete=models.PROTECT,
        related_name="opening_supplier_debts",
    )
    supplier = models.ForeignKey(
        "warehouse.Supplier",
        on_delete=models.PROTECT,
        related_name="opening_debts",
    )
    category = models.ForeignKey(
        "warehouse.MaterialCategory",
        on_delete=models.PROTECT,
        related_name="opening_debts",
    )
    amount = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.UZS)
    exchange_rate = models.DecimalField(
        max_digits=18,
        decimal_places=2,
        default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    amount_uzs = models.DecimalField(max_digits=18, decimal_places=2, default=Decimal("0.00"))
    date = models.DateField(db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["project", "category", "is_cancelled"]),
            models.Index(fields=["project", "date", "is_cancelled"]),
            models.Index(fields=["supplier", "is_cancelled"], name="fin_osd_sup_active_idx"),
            models.Index(
                fields=["-date", "-id"],
                condition=models.Q(is_cancelled=False),
                name="fin_osd_active_order_idx",
            ),
        ]

    def save(self, *args, **kwargs):
        _quantize_uzs_fields(self)
        super().save(*args, **kwargs)
