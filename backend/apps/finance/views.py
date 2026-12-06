from datetime import date
import django_filters
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.finance.models import (
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.finance.serializers import (
    ProjectExpenseSerializer,
    ProjectRevenueSerializer,
    SupplierPaymentSerializer,
    WorkerPayrollSerializer,
)
from apps.finance.services import (
    cancel_finance_record,
    create_project_expense,
    create_project_revenue,
    create_supplier_payment,
    create_worker_payroll,
    get_category_summary,
    get_daily_expenses,
    get_dashboard_summary,
    get_monthly_summary,
)
from apps.users.permissions import TransactionalRecordPermission, scope_queryset
from apps.warehouse.serializers import CancelReasonSerializer


class SupplierPaymentFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="category__code")

    class Meta:
        model = SupplierPayment
        fields = ["project", "supplier", "category", "payment_method", "is_cancelled", "category_code"]


class SupplierPaymentViewSet(viewsets.ModelViewSet):
    serializer_class = SupplierPaymentSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = SupplierPaymentFilter
    search_fields = ["supplier__name", "notes"]

    def get_queryset(self):
        qs = SupplierPayment.objects.select_related("project", "supplier", "category", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = create_supplier_payment(serializer.validated_data, request.user)
        return Response(self.get_serializer(payment).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "To'lov")
        return Response(self.get_serializer(updated).data)


class WorkerPayrollFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = WorkerPayroll
        fields = ["project", "payment_method", "is_cancelled"]


class WorkerPayrollViewSet(viewsets.ModelViewSet):
    serializer_class = WorkerPayrollSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = WorkerPayrollFilter
    search_fields = ["worker_or_brigade_name", "work_description", "notes"]

    def get_queryset(self):
        qs = WorkerPayroll.objects.select_related("project", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_worker_payroll(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Ishchilar haqi")
        return Response(self.get_serializer(updated).data)


class ProjectExpenseFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = ProjectExpense
        fields = ["project", "category", "payment_method", "is_cancelled"]


class ProjectExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectExpenseSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = ProjectExpenseFilter
    search_fields = ["title", "notes"]

    def get_queryset(self):
        qs = ProjectExpense.objects.select_related("project", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_project_expense(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Xarajat")
        return Response(self.get_serializer(updated).data)


class ProjectRevenueFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = ProjectRevenue
        fields = ["project", "source_type", "payment_method", "is_cancelled"]


class ProjectRevenueViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectRevenueSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = ProjectRevenueFilter
    search_fields = ["payer_name", "apartment_info", "notes"]

    def get_queryset(self):
        qs = ProjectRevenue.objects.select_related("project", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_project_revenue(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Pul yig'imi")
        return Response(self.get_serializer(updated).data)


class DashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(get_dashboard_summary(request.user, project_id=pid))


class CategorySummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, code: str):
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(get_category_summary(request.user, code, project_id=pid))


class DailyExpensesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        raw_date = request.query_params.get("date")
        try:
            target = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            target = timezone.localdate()
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(get_daily_expenses(request.user, target, project_id=pid))


class MonthlyChartsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        raw_year = request.query_params.get("year")
        year = int(raw_year) if raw_year and raw_year.isdigit() else timezone.localdate().year
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(get_monthly_summary(request.user, year, project_id=pid))
