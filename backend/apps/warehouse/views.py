from decimal import Decimal
import django_filters
from django.db.models import Q, Sum
from django.db.models.functions import Coalesce
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.users.permissions import (
    CatalogPermission,
    SupplierPermission,
    TransactionalRecordPermission,
    scope_queryset,
)
from apps.warehouse.models import (
    Material,
    MaterialCategory,
    MaterialExpense,
    MaterialIncome,
    MaterialTransfer,
    ProjectStock,
    Supplier,
)
from apps.warehouse.serializers import (
    CancelReasonSerializer,
    MaterialCategorySerializer,
    MaterialExpenseSerializer,
    MaterialIncomeSerializer,
    MaterialSerializer,
    MaterialTransferSerializer,
    ProjectStockSerializer,
    SupplierSerializer,
)
from apps.warehouse.services import (
    cancel_material_expense,
    cancel_material_income,
    cancel_material_transfer,
    create_material_expense,
    create_material_income,
    create_material_transfer,
)


class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.filter(is_cancelled=False)
    serializer_class = SupplierSerializer
    permission_classes = [SupplierPermission]
    search_fields = ["name", "phone", "inn", "contact_person"]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class MaterialCategoryViewSet(viewsets.ModelViewSet):
    queryset = MaterialCategory.objects.filter(is_cancelled=False)
    serializer_class = MaterialCategorySerializer
    permission_classes = [CatalogPermission]
    pagination_class = None


class MaterialViewSet(viewsets.ModelViewSet):
    queryset = Material.objects.select_related("category").filter(is_cancelled=False)
    serializer_class = MaterialSerializer
    permission_classes = [CatalogPermission]
    filterset_fields = ["category", "category__code"]
    search_fields = ["name"]
    pagination_class = None

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class MaterialIncomeFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="material__category__code")

    class Meta:
        model = MaterialIncome
        fields = ["project", "material", "supplier", "payment_method", "currency", "is_cancelled", "category_code"]


class MaterialIncomeViewSet(viewsets.ModelViewSet):
    serializer_class = MaterialIncomeSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialIncomeFilter
    search_fields = ["invoice_number", "notes", "supplier__name", "material__name", "size_spec"]
    ordering_fields = ["date", "total_price_uzs", "quantity", "id"]

    def get_queryset(self):
        qs = (
            MaterialIncome.objects.select_related("project", "material__category", "supplier", "created_by")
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
        income = create_material_income(serializer.validated_data, request.user)
        return Response(self.get_serializer(income).data, status=status.HTTP_201_CREATED)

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


class MaterialExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = MaterialExpenseSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialExpenseFilter
    search_fields = ["block_or_floor", "notes", "material__name"]

    def get_queryset(self):
        qs = MaterialExpense.objects.select_related("project", "material__category", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        expense = create_material_expense(serializer.validated_data, request.user)
        return Response(self.get_serializer(expense).data, status=status.HTTP_201_CREATED)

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

    class Meta:
        model = MaterialTransfer
        fields = ["from_project", "to_project", "material", "is_cancelled", "category_code"]


class MaterialTransferViewSet(viewsets.ModelViewSet):
    serializer_class = MaterialTransferSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = MaterialTransferFilter
    search_fields = ["notes", "material__name"]

    def get_queryset(self):
        qs = MaterialTransfer.objects.select_related(
            "from_project", "to_project", "material__category", "created_by"
        ).all()
        return scope_queryset(qs, self.request.user, project_field="transfer", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        transfer = create_material_transfer(serializer.validated_data, request.user)
        return Response(self.get_serializer(transfer).data, status=status.HTTP_201_CREATED)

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
