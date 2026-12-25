from decimal import Decimal, InvalidOperation
import django_filters
from django.db import transaction
from django.db.models import Q, Sum, prefetch_related_objects
from django.db.models.functions import Coalesce
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.base import (
    AdminCrudTransactionMixin,
    Currency,
    execute_batch_create,
    serialize_created_records,
    soft_archive_catalog,
    validate_batch_items,
)
from apps.finance.models import OpeningSupplierDebt, SupplierPayment

from apps.users.permissions import (
    CatalogPermission,
    MaterialPermission,
    SupplierPermission,
    TransactionalRecordPermission,
    scope_queryset,
)
from apps.warehouse.models import (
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
from apps.warehouse.serializers import (
    CancelReasonSerializer,
    DocumentGroupSerializer,
    InventoryAuditSerializer,
    MaterialCategorySerializer,
    MaterialExpenseSerializer,
    MaterialIncomeSerializer,
    MaterialReturnSerializer,
    MaterialSerializer,
    MaterialTransferSerializer,
    OpeningStockSerializer,
    ProjectStockSerializer,
    SupplierSerializer,
)
from apps.warehouse.document_service import (
    cancel_document_group,
    create_posted_group_for_records,
    post_document_group,
    save_draft_group,
    sync_document_group,
    unpost_document_group,
)
from apps.warehouse.services import (
    cancel_inventory_audit,
    cancel_material_expense,
    cancel_material_income,
    cancel_material_return,
    cancel_material_transfer,
    cancel_opening_stock,
    create_inventory_audit,
    create_material_expense,
    create_material_income,
    create_material_income_batch,
    create_material_return,
    create_material_transfer,
    create_opening_stock,
    update_material_expense,
    update_material_income,
    update_material_transfer,
    update_opening_stock,
)
from apps.warehouse.calculator import (
    MATERIAL_DENSITIES,
    STANDARD_MATERIALS,
    calculate_custom_material,
    calculate_standard_material,
    seed_standard_materials,
)


class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.filter(is_cancelled=False)
    serializer_class = SupplierSerializer
    permission_classes = [SupplierPermission]
    search_fields = ["name", "phone", "inn", "contact_person"]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        sup = self.get_object()
        has_links = (
            MaterialIncome.objects.filter(supplier=sup, is_cancelled=False).exists()
            or SupplierPayment.objects.filter(supplier=sup, is_cancelled=False).exists()
            or OpeningSupplierDebt.objects.filter(supplier=sup, is_cancelled=False).exists()
        )
        return soft_archive_catalog(
            sup,
            request.user,
            has_links,
            "Bu yetkazib beruvchiga bog'langan faol kirim yoki to'lovlar mavjud.",
        )


class MaterialCategoryViewSet(viewsets.ModelViewSet):
    queryset = MaterialCategory.objects.filter(is_cancelled=False)
    serializer_class = MaterialCategorySerializer
    permission_classes = [CatalogPermission]
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        cat = self.get_object()
        has_links = (
            Material.objects.filter(category=cat, is_cancelled=False).exists()
            or SupplierPayment.objects.filter(category=cat, is_cancelled=False).exists()
            or OpeningSupplierDebt.objects.filter(category=cat, is_cancelled=False).exists()
        )
        return soft_archive_catalog(
            cat,
            request.user,
            has_links,
            "Bu kategoriyada faol mahsulotlar yoki to'lovlar mavjud.",
        )


class MaterialViewSet(viewsets.ModelViewSet):
    queryset = Material.objects.select_related("category").filter(is_cancelled=False)
    serializer_class = MaterialSerializer
    permission_classes = [MaterialPermission]
    filterset_fields = ["category", "category__code"]
    search_fields = ["name"]
    pagination_class = None

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        mat = self.get_object()
        has_links = (
            ProjectStock.objects.filter(material=mat, quantity_remaining__gt=0).exists()
            or MaterialIncome.objects.filter(material=mat, is_cancelled=False).exists()
            or MaterialExpense.objects.filter(material=mat, is_cancelled=False).exists()
            or MaterialTransfer.objects.filter(material=mat, is_cancelled=False).exists()
            or OpeningStock.objects.filter(material=mat, is_cancelled=False).exists()
        )
        return soft_archive_catalog(
            mat,
            request.user,
            has_links,
            "Bu mahsulot bo'yicha faol harakatlar yoki ombor qoldig'i mavjud.",
        )

    @action(detail=False, methods=["get"], url_path="calculator-presets", permission_classes=[IsAuthenticated])
    def calculator_presets(self, request):
        return Response({"densities": MATERIAL_DENSITIES, "presets_count": len(STANDARD_MATERIALS)})

    @action(detail=False, methods=["post"], url_path="seed-standards", permission_classes=[MaterialPermission])
    def seed_standards(self, request):
        created_count, total_count = seed_standard_materials(user=request.user)
        return Response({"created": created_count, "total": total_count})

    @action(detail=False, methods=["post"], url_path="calculate", permission_classes=[IsAuthenticated])
    def calculate(self, request):
        data = request.data
        mode = (data.get("mode") or "standard").strip().lower()
        if mode == "custom":
            def _dec(key: str, default=None):
                raw = data.get(key)
                if raw is None or str(raw).strip() == "":
                    if default is not None:
                        return default
                    raise ValidationError({key: "Qiymat kiritilishi shart."})
                try:
                    return Decimal(str(raw))
                except (InvalidOperation, ValueError):
                    raise ValidationError({key: "Noto'g'ri raqam."})

            return Response(
                calculate_custom_material(
                    shape=(data.get("shape") or "box").strip().lower(),
                    length_mm=_dec("length_mm"),
                    width_mm=_dec("width_mm"),
                    thickness_mm=_dec("thickness_mm"),
                    wall_mm=_dec("wall_mm", Decimal("0")),
                    density_kg_m3=_dec("density_kg_m3"),
                    count=_dec("count", Decimal("1")),
                )
            )

        mat_id = data.get("material_id")
        if not mat_id:
            raise ValidationError({"material_id": "Material tanlanishi shart."})
        mat = Material.objects.filter(pk=mat_id, is_cancelled=False).first()
        if not mat:
            raise ValidationError({"material_id": "Material topilmadi."})
        try:
            qty = Decimal(str(data.get("quantity") or "0"))
        except (InvalidOperation, ValueError):
            raise ValidationError({"quantity": "Miqdor noto'g'ri formatda."})
        return Response(calculate_standard_material(mat, str(data.get("input_unit") or mat.unit), qty))


class MaterialIncomeFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code")

    class Meta:
        model = MaterialIncome
        fields = ["project", "material", "supplier", "payment_method", "currency", "is_cancelled", "category_code"]


class MaterialIncomeViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(update_material_income)
    _cancel_fn = staticmethod(cancel_material_income)
    serializer_class = MaterialIncomeSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialIncomeFilter
    search_fields = ["invoice_number", "notes", "supplier__name", "material__name", "size_spec", "doc_group__doc_number"]
    ordering_fields = [
        "id",
        "date",
        "material__name",
        "supplier__name",
        "project__name",
        "quantity",
        "unit_price",
        "total_price_uzs",
        "paid_amount_uzs",
    ]

    def get_queryset(self):
        qs = (
            MaterialIncome.objects.select_related("project", "material__category", "supplier", "created_by", "doc_group")
            .annotate(
                linked_paid_uzs=Coalesce(
                    Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                    Decimal("0.00"),
                )
            )
            .order_by("-date", "-id")
        )
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            income = create_material_income(serializer.validated_data, request.user)
            create_posted_group_for_records(
                doc_type="INCOME",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[income],
                user=request.user,
            )
        return Response(self.get_serializer(income).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        if not isinstance(request.data, dict):
            raise ValidationError({"detail": "So'rov tanasi JSON obyekt bo'lishi kerak."})
        data = request.data
        raw_items = data.get("items")

        try:
            paid_uzs = Decimal(str(data.get("paid_amount_uzs") or "0.00"))
        except (InvalidOperation, ValueError):
            raise ValidationError({"paid_amount_uzs": "To'langan summa noto'g'ri formatda."})

        header_defaults = {
            "project": data.get("project"),
            "date": data.get("date"),
            "currency": data.get("currency", Currency.UZS),
            "exchange_rate": data.get("exchange_rate", "1.00"),
            "payment_method": data.get("payment_method", "BANK_TRANSFER"),
            "notes": data.get("notes") or "",
            "paid_amount_uzs": "0.00",
        }
        validated_items = validate_batch_items(self, raw_items, header_defaults)

        created = create_material_income_batch(validated_items, paid_uzs, request.user)
        doc_group = create_posted_group_for_records(
            doc_type="INCOME",
            header_data={**dict(data), "paid_amount_uzs": f"{paid_uzs:.2f}"},
            raw_rows=raw_items,
            records=created,
            user=request.user,
        )
        return Response(
            {
                "count": len(created),
                "doc_group": doc_group.id,
                "doc_number": doc_group.doc_number,
                "doc_status": doc_group.status,
                "results": serialize_created_records(self, created),
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        income = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_material_income(income, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class MaterialExpenseFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code")

    class Meta:
        model = MaterialExpense
        fields = ["project", "material", "is_cancelled", "category_code"]


class MaterialExpenseViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(update_material_expense)
    _cancel_fn = staticmethod(cancel_material_expense)
    serializer_class = MaterialExpenseSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialExpenseFilter
    search_fields = ["block_or_floor", "notes", "material__name"]
    ordering_fields = ["id", "date", "material__name", "project__name", "quantity", "total_cost_uzs"]

    def get_queryset(self):
        qs = MaterialExpense.objects.select_related("project", "material__category", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            expense = create_material_expense(serializer.validated_data, request.user)
            create_posted_group_for_records(
                doc_type="EXPENSE",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[expense],
                user=request.user,
            )
        return Response(self.get_serializer(expense).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "project": data.get("project"),
                "date": data.get("date"),
                "notes": data.get("notes") or "",
            },
            create_material_expense,
            doc_type="EXPENSE",
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        expense = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_material_expense(expense, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class MaterialTransferFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code")
    project = django_filters.NumberFilter(method="filter_project")

    class Meta:
        model = MaterialTransfer
        fields = ["from_project", "to_project", "material", "is_cancelled", "category_code"]

    def filter_project(self, queryset, name, value):
        if value is None:
            return queryset
        return queryset.filter(Q(from_project_id=value) | Q(to_project_id=value))


class MaterialTransferViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(update_material_transfer)
    _cancel_fn = staticmethod(cancel_material_transfer)
    serializer_class = MaterialTransferSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialTransferFilter
    search_fields = ["notes", "material__name"]
    ordering_fields = ["id", "date", "material__name", "from_project__name", "to_project__name", "quantity"]

    def get_queryset(self):
        qs = MaterialTransfer.objects.select_related(
            "from_project", "to_project", "material__category", "created_by", "doc_group"
        ).all()
        return scope_queryset(qs, self.request.user, project_field="transfer", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            transfer = create_material_transfer(serializer.validated_data, request.user)
            create_posted_group_for_records(
                doc_type="TRANSFER",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[transfer],
                user=request.user,
            )
        return Response(self.get_serializer(transfer).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "from_project": data.get("from_project"),
                "to_project": data.get("to_project"),
                "date": data.get("date"),
                "notes": data.get("notes") or "",
            },
            create_material_transfer,
            doc_type="TRANSFER",
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        transfer = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_material_transfer(transfer, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class ProjectStockViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ProjectStockSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ["project", "material", "material__category__code"]
    pagination_class = None

    def get_queryset(self):
        qs = ProjectStock.objects.select_related("project", "material__category").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=False)


class OpeningStockFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code")

    class Meta:
        model = OpeningStock
        fields = ["project", "material", "is_cancelled", "category_code"]


class OpeningStockViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(update_opening_stock)
    _cancel_fn = staticmethod(cancel_opening_stock)
    serializer_class = OpeningStockSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = OpeningStockFilter
    search_fields = ["notes", "material__name"]
    ordering_fields = ["id", "date", "material__name", "project__name", "quantity", "total_value_uzs"]

    def get_queryset(self):
        qs = OpeningStock.objects.select_related("project", "material__category", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        opening = create_opening_stock(serializer.validated_data, request.user)
        return Response(self.get_serializer(opening).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "project": data.get("project"),
                "date": data.get("date"),
                "notes": data.get("notes") or "",
            },
            create_opening_stock,
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        opening = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_opening_stock(opening, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class DocumentGroupFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = DocumentGroup
        fields = ["doc_type", "status", "project", "is_cancelled"]


class DocumentGroupViewSet(viewsets.ModelViewSet):
    """1C hujjat sarlavhasi (Qoralama saqlash, O'tkazish / Provesti, Bekor qilish)."""

    serializer_class = DocumentGroupSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = DocumentGroupFilter
    search_fields = [
        "doc_number",
        "notes",
        "project__name",
        "incomes__material__name",
        "incomes__supplier__name",
        "incomes__invoice_number",
        "expenses__material__name",
        "transfers__material__name",
        "supplier_payments__supplier__name",
        "payrolls__worker_or_brigade_name",
        "project_expenses__title",
        "project_revenues__payer_name",
        "house_purchases__owner_name",
        "house_purchases__house_address",
        "house_payments__house_purchase__owner_name",
        "apartment_allowances__recipient_name",
    ]
    ordering_fields = ["id", "date", "doc_number", "status"]

    _DOC_PREFETCH_MAP = {
        "INCOME": ("incomes__material", "incomes__supplier"),
        "EXPENSE": ("expenses__material",),
        "TRANSFER": ("transfers__material",),
        "PAYMENT": ("supplier_payments__supplier",),
        "PAYROLL": ("payrolls",),
        "EXTRA": ("project_expenses",),
        "REVENUE": ("project_revenues",),
        "HOUSE_PURCHASE": ("house_purchases",),
        "HOUSE_PAYMENT": ("house_payments__house_purchase",),
        "ALLOWANCE": ("apartment_allowances",),
    }

    def get_queryset(self):
        qs = DocumentGroup.objects.select_related("project", "secondary_project", "created_by")
        req = getattr(self, "request", None)
        doc_type = (req.query_params.get("doc_type") or "").strip().upper() if req else ""
        if self.action == "list" and doc_type in self._DOC_PREFETCH_MAP:
            qs = qs.prefetch_related(*self._DOC_PREFETCH_MAP[doc_type])
        user = self.request.user
        from apps.users.models import UserRole

        if user.is_authenticated and user.role == UserRole.PROJECT_MANAGER:
            allowed_ids = list(user.assigned_projects.values_list("id", flat=True))
            return qs.filter(Q(project_id__in=allowed_ids) | Q(secondary_project_id__in=allowed_ids))
        return scope_queryset(qs, user, project_field="project", operator_own_only=True)

    def _prefetch_groups_by_type(self, groups: list[DocumentGroup]) -> None:
        by_type: dict[str, list[DocumentGroup]] = {}
        for g in groups:
            if g.doc_type in self._DOC_PREFETCH_MAP:
                by_type.setdefault(g.doc_type, []).append(g)
        for dt, subset in by_type.items():
            prefetch_related_objects(subset, *self._DOC_PREFETCH_MAP[dt])

    def _refetch_group(self, pk: int) -> DocumentGroup:
        group = self.get_queryset().get(pk=pk)
        self._prefetch_groups_by_type([group])
        return group

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        doc_type = (request.query_params.get("doc_type") or "").strip().upper()
        page = self.paginate_queryset(queryset)
        items = list(page) if page is not None else list(queryset)
        if doc_type not in self._DOC_PREFETCH_MAP:
            self._prefetch_groups_by_type(items)
        serializer = self.get_serializer(items, many=True)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    _CHILD_SELECT_MAP = {
        "INCOME": ("project", "material__category", "supplier", "created_by", "doc_group"),
        "EXPENSE": ("project", "material__category", "created_by", "doc_group"),
        "TRANSFER": ("from_project", "to_project", "material__category", "created_by", "doc_group"),
        "PAYMENT": ("project", "supplier", "category", "created_by", "doc_group"),
        "PAYROLL": ("project", "brigade", "created_by", "doc_group"),
        "EXTRA": ("project", "created_by", "doc_group"),
        "REVENUE": ("project", "created_by", "doc_group"),
        "HOUSE_PURCHASE": ("project", "created_by", "doc_group"),
        "HOUSE_PAYMENT": ("project", "house_purchase", "created_by", "doc_group"),
        "ALLOWANCE": ("project", "house_purchase", "created_by", "doc_group"),
    }

    def retrieve(self, request, *args, **kwargs):
        group = self.get_object()
        from apps.finance.models import ExpenseType
        from apps.warehouse.document_service import CHILD_MODEL_CONFIG

        ser_cls, rel_name, _, _ = CHILD_MODEL_CONFIG.get(group.doc_type, (None, None, None, None))
        children_data = []
        if ser_cls and rel_name and (group.status == "POSTED" or group.is_cancelled):
            children = getattr(group, rel_name).all()
            if not group.is_cancelled:
                children = children.filter(is_cancelled=False)
            selects = self._CHILD_SELECT_MAP.get(group.doc_type)
            if selects:
                children = children.select_related(*selects)
            if group.doc_type == "INCOME":
                children = children.annotate(
                    linked_paid_uzs=Coalesce(
                        Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                        Decimal("0.00"),
                    )
                )
            elif group.doc_type == "HOUSE_PURCHASE":
                children = children.annotate(
                    paid_uzs_agg=Coalesce(
                        Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                        Decimal("0.00"),
                    )
                )
            children_list = list(children.order_by("id"))
            if not group.is_cancelled:
                group._prefetched_objects_cache = {rel_name: children_list}
            ctx = {"request": request}
            if group.doc_type == "EXTRA":
                ctx["expense_type_map"] = dict(ExpenseType.objects.values_list("code", "name"))
            children_data = ser_cls(children_list, many=True, context=ctx).data
        data = self.get_serializer(group).data
        data["children"] = children_data
        return Response(data)

    def create(self, request, *args, **kwargs):
        if not isinstance(request.data, dict):
            raise ValidationError({"detail": "So'rov tanasi JSON obyekt bo'lishi kerak."})
        data = request.data
        self.get_serializer(data={**data, "doc_number": data.get("doc_number") or "PENDING"}).is_valid(
            raise_exception=True
        )
        group = save_draft_group(
            group=None,
            doc_type=data.get("doc_type", "INCOME"),
            date_val=data.get("date"),
            header_data=data.get("header_payload") or {},
            rows_data=data.get("rows_payload") or [],
            user=request.user,
            doc_number=data.get("doc_number") or "",
        )
        return Response(self.get_serializer(group).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        if not isinstance(request.data, dict):
            raise ValidationError({"detail": "So'rov tanasi JSON obyekt bo'lishi kerak."})
        group = self.get_object()
        data = request.data
        self.get_serializer(data=data, partial=True).is_valid(raise_exception=True)
        updated = save_draft_group(
            group=group,
            doc_type=data.get("doc_type") or group.doc_type,
            date_val=data.get("date") or group.date,
            header_data=data.get("header_payload") if "header_payload" in data else group.header_payload,
            rows_data=data.get("rows_payload") if "rows_payload" in data else group.rows_payload,
            user=request.user,
            doc_number=data.get("doc_number") or "",
        )
        return Response(self.get_serializer(updated).data)

    @action(detail=True, methods=["post"])
    def post(self, request, pk=None):
        group = self.get_object()
        updated = post_document_group(group, request.user)
        return Response(self.get_serializer(self._refetch_group(updated.pk)).data)

    @action(detail=True, methods=["post"])
    def unpost(self, request, pk=None):
        group = self.get_object()
        reason = (request.data.get("reason") if isinstance(request.data, dict) else None) or "O'tkazish bekor qilindi"
        updated = unpost_document_group(group, request.user, reason)
        return Response(self.get_serializer(self._refetch_group(updated.pk)).data)

    @action(detail=True, methods=["post"])
    def sync(self, request, pk=None):
        group = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        updated = sync_document_group(
            group,
            date_val=data.get("date"),
            header_data=data.get("header_payload"),
            rows_data=data.get("rows_payload"),
            extra_rows=data.get("extra_rows"),
            user=request.user,
        )
        return Response(self.get_serializer(self._refetch_group(updated.pk)).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        group = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_document_group(group, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)

    def destroy(self, request, *args, **kwargs):
        group = self.get_object()
        reason = (request.data.get("cancel_reason") if isinstance(request.data, dict) else None) or "Admin tomonidan o'chirildi"
        updated = cancel_document_group(group, request.user, reason)
        return Response(self.get_serializer(updated).data, status=status.HTTP_200_OK)


class MaterialReturnFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code", lookup_expr="iexact")

    class Meta:
        model = MaterialReturn
        fields = ["project", "material", "supplier", "refund_method", "is_cancelled"]


class MaterialReturnViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "head", "options"]
    serializer_class = MaterialReturnSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialReturnFilter
    search_fields = ["material__name", "supplier__name", "notes"]

    def get_queryset(self):
        qs = MaterialReturn.objects.select_related("project", "material", "supplier", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ret = create_material_return(serializer.validated_data, request.user)
        return Response(self.get_serializer(ret).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        ret = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_material_return(ret, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class InventoryAuditFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code", lookup_expr="iexact")

    class Meta:
        model = InventoryAudit
        fields = ["project", "material", "is_cancelled"]


class InventoryAuditViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "head", "options"]
    serializer_class = InventoryAuditSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = InventoryAuditFilter
    search_fields = ["material__name", "notes"]

    def get_queryset(self):
        qs = InventoryAudit.objects.select_related("project", "material", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        audit = create_inventory_audit(serializer.validated_data, request.user)
        return Response(self.get_serializer(audit).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        audit = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_inventory_audit(audit, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)
