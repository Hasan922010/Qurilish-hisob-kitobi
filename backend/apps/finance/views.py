from datetime import date
from decimal import Decimal
import django_filters
from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.base import AdminCrudTransactionMixin, Currency, PaymentMethod, execute_batch_create, soft_archive_catalog
from apps.finance.models import (
    ApartmentAllowance,
    Brigade,
    Debtor,
    DebtorPayment,
    DirectorCashDirection,
    DirectorCashFlow,
    ExpenseType,
    HousePurchase,
    HousePurchasePayment,
    OpeningSupplierDebt,
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.finance.serializers import (
    ApartmentAllowanceSerializer,
    BrigadeSerializer,
    DebtorPaymentSerializer,
    DebtorSerializer,
    DirectorCashFlowSerializer,
    ExpenseTypeSerializer,
    HousePurchasePaymentSerializer,
    HousePurchaseSerializer,
    OpeningSupplierDebtSerializer,
    ProjectExpenseSerializer,
    ProjectRevenueSerializer,
    SupplierPaymentSerializer,
    WorkerPayrollSerializer,
)
from apps.finance.services import (
    _resolve_scope,
    cancel_debtor,
    cancel_finance_record,
    cancel_house_purchase,
    create_apartment_allowance,
    create_debtor,
    create_debtor_payment,
    create_director_cash_flow,
    create_house_purchase,
    create_house_purchase_payment,
    create_opening_supplier_debt,
    create_project_expense,
    create_project_revenue,
    create_supplier_payment,
    create_worker_payroll,
    get_brigade_summary_cards,
    get_category_summary,
    get_daily_expenses,
    get_dashboard_summary,
    get_monthly_summary,
    update_finance_record,
)
from apps.users.permissions import BrigadePermission, CatalogPermission, TransactionalRecordPermission, scope_queryset
from apps.warehouse.serializers import CancelReasonSerializer


class SupplierPaymentFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    category_code = django_filters.CharFilter(field_name="category__code")

    class Meta:
        model = SupplierPayment
        fields = ["project", "supplier", "category", "payment_method", "is_cancelled", "category_code"]


class SupplierPaymentViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "To'lov"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Yetkazib beruvchiga to'lov"
    serializer_class = SupplierPaymentSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = SupplierPaymentFilter
    search_fields = ["supplier__name", "notes"]
    ordering_fields = ["id", "date", "supplier__name", "project__name", "category__name", "amount_uzs"]

    def get_queryset(self):
        qs = SupplierPayment.objects.select_related("project", "supplier", "category", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            payment = create_supplier_payment(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="PAYMENT",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[payment],
                user=request.user,
            )
        return Response(self.get_serializer(payment).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "project": data.get("project"),
                "date": data.get("date"),
                "currency": data.get("currency", Currency.UZS),
                "exchange_rate": data.get("exchange_rate", "1.00"),
                "payment_method": data.get("payment_method", "BANK_TRANSFER"),
                "notes": data.get("notes") or "",
            },
            create_supplier_payment,
            doc_type="PAYMENT",
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "To'lov")
        return Response(self.get_serializer(updated).data)


def _list_with_totals(viewset, queryset, totals: dict):
    """Paginate queryset and attach filtered active-record totals to the response."""
    page = viewset.paginate_queryset(queryset)
    if page is not None:
        serializer = viewset.get_serializer(page, many=True)
        resp = viewset.get_paginated_response(serializer.data)
        resp.data["totals"] = totals
        return resp
    serializer = viewset.get_serializer(queryset, many=True)
    return Response({"results": serializer.data, "count": len(serializer.data), "totals": totals})


class BrigadeViewSet(viewsets.ModelViewSet):
    queryset = Brigade.objects.filter(is_cancelled=False).select_related("project")
    serializer_class = BrigadeSerializer
    permission_classes = [BrigadePermission]
    pagination_class = None
    search_fields = ["name", "leader_name", "specialty", "phone", "project__name"]

    def get_queryset(self):
        qs = Brigade.objects.filter(is_cancelled=False).select_related("project")
        user = getattr(self.request, "user", None)
        if getattr(user, "role", None) == "PROJECT_MANAGER":
            allowed_ids = list(user.assigned_projects.values_list("id", flat=True))
            qs = qs.filter(Q(project_id__in=allowed_ids) | Q(project__isnull=True))
        raw_project = self.request.query_params.get("project")
        if raw_project and raw_project != "all":
            try:
                pid = int(raw_project)
            except (TypeError, ValueError):
                return qs.none()
            qs = qs.filter(
                Q(project_id=pid) | Q(project__isnull=True) | Q(payrolls__project_id=pid, payrolls__is_cancelled=False)
            ).distinct()
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @transaction.atomic
    def perform_update(self, serializer):
        brigade = serializer.save()
        WorkerPayroll.objects.filter(brigade=brigade).update(worker_or_brigade_name=brigade.name)

    def destroy(self, request, *args, **kwargs):
        brigade = self.get_object()
        has_links = WorkerPayroll.objects.filter(brigade=brigade, is_cancelled=False).exists()
        return soft_archive_catalog(
            brigade,
            request.user,
            has_links,
            "Bu brigadaga bog'langan faol ish haqi yozuvlari mavjud.",
        )


class WorkerPayrollFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = WorkerPayroll
        fields = ["project", "brigade", "payment_method", "is_cancelled"]


class WorkerPayrollViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Ish haqi"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Ish haqi"
    serializer_class = WorkerPayrollSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = WorkerPayrollFilter
    search_fields = ["worker_or_brigade_name", "brigade__name", "work_description", "notes"]
    ordering_fields = ["id", "date", "worker_or_brigade_name", "project__name", "accrued_amount_uzs", "paid_amount_uzs"]

    def get_queryset(self):
        qs = WorkerPayroll.objects.select_related("project", "brigade", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        agg = queryset.filter(is_cancelled=False).aggregate(
            active_count=Count("id"),
            accrued=Coalesce(Sum("accrued_amount_uzs"), Decimal("0.00")),
            paid=Coalesce(Sum("paid_amount_uzs"), Decimal("0.00")),
            cash_paid=Coalesce(
                Sum("paid_amount_uzs", filter=Q(payment_method=PaymentMethod.CASH)), Decimal("0.00")
            ),
            bank_paid=Coalesce(
                Sum("paid_amount_uzs", filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), Decimal("0.00")
            ),
        )
        totals = {
            "active_count": agg["active_count"],
            "accrued_uzs": f"{agg['accrued']:.2f}",
            "paid_uzs": f"{agg['paid']:.2f}",
            "debt_uzs": f"{(agg['accrued'] - agg['paid']):.2f}",
            "cash_paid_uzs": f"{agg['cash_paid']:.2f}",
            "bank_paid_uzs": f"{agg['bank_paid']:.2f}",
        }
        # Compute per-brigade summary before brigade filter so all brigade cards stay visible while filtered
        scope_params = request.query_params.copy()
        scope_params.pop("brigade", None)
        raw_project = request.query_params.get("project")
        project_id_arg = None
        if raw_project:
            try:
                project_id_arg = int(raw_project)
            except (TypeError, ValueError):
                project_id_arg = None
        proj_ids, _ = _resolve_scope(request.user, project_id_arg)
        scope_filter = WorkerPayrollFilter(scope_params, queryset=self.get_queryset().filter(is_cancelled=False))
        by_brigade = get_brigade_summary_cards(project_ids=proj_ids, payroll_qs=scope_filter.qs)

        resp = _list_with_totals(self, queryset, totals)
        resp.data["by_brigade"] = by_brigade
        return resp

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = create_worker_payroll(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="PAYROLL",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[obj],
                user=request.user,
            )
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "project": data.get("project"),
                "date": data.get("date"),
                "currency": data.get("currency", Currency.UZS),
                "exchange_rate": data.get("exchange_rate", "1.00"),
                "payment_method": data.get("payment_method", "CASH"),
                "notes": data.get("notes") or "",
            },
            create_worker_payroll,
            doc_type="PAYROLL",
        )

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


class ExpenseTypeViewSet(viewsets.ModelViewSet):
    queryset = ExpenseType.objects.filter(is_cancelled=False)
    serializer_class = ExpenseTypeSerializer
    permission_classes = [CatalogPermission]
    pagination_class = None

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        et = self.get_object()
        has_links = ProjectExpense.objects.filter(category=et.code, is_cancelled=False).exists()
        return soft_archive_catalog(
            et,
            request.user,
            has_links,
            "Bu xarajat turi bo'yicha faol xarajat yozuvlari mavjud.",
        )


class ProjectExpenseViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Xarajat"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Xarajat"
    serializer_class = ProjectExpenseSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = ProjectExpenseFilter

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        req = self.request
        et_map = getattr(req, "_cached_et_map", None)
        if et_map is None:
            all_et = list(ExpenseType.objects.values_list("code", "name", "is_cancelled"))
            et_map = {c: n for c, n, _ in all_et}
            active_codes = {c for c, _, cancelled in all_et if not cancelled}
            req._cached_et_map = et_map
            req._cached_active_codes = active_codes
        ctx["expense_type_map"] = et_map
        ctx["active_expense_codes"] = req._cached_active_codes
        return ctx
    search_fields = ["title", "notes"]
    ordering_fields = ["id", "date", "title", "category", "project__name", "amount_uzs"]

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["expense_type_map"] = dict(ExpenseType.objects.values_list("code", "name"))
        return ctx

    def get_queryset(self):
        qs = ProjectExpense.objects.select_related("project", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = create_project_expense(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="EXTRA",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[obj],
                user=request.user,
            )
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "project": data.get("project"),
                "date": data.get("date"),
                "currency": data.get("currency", Currency.UZS),
                "exchange_rate": data.get("exchange_rate", "1.00"),
                "payment_method": data.get("payment_method", "CASH"),
                "notes": data.get("notes") or "",
            },
            create_project_expense,
            doc_type="EXTRA",
        )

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


class ProjectRevenueViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Tushum"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Tushum / Kirim"
    serializer_class = ProjectRevenueSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = ProjectRevenueFilter
    search_fields = ["payer_name", "apartment_info", "notes"]
    ordering_fields = ["id", "date", "payer_name", "source_type", "project__name", "amount_uzs"]

    def get_queryset(self):
        qs = ProjectRevenue.objects.select_related("project", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = create_project_revenue(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="REVENUE",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[obj],
                user=request.user,
            )
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        return execute_batch_create(
            self,
            request,
            {
                "project": data.get("project"),
                "date": data.get("date"),
                "currency": data.get("currency", Currency.UZS),
                "exchange_rate": data.get("exchange_rate", "1.00"),
                "payment_method": data.get("payment_method", "CASH"),
                "notes": data.get("notes") or "",
            },
            create_project_revenue,
            doc_type="REVENUE",
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Pul yig'imi")
        return Response(self.get_serializer(updated).data)


class HousePurchaseFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    only_debt = django_filters.BooleanFilter(method="filter_only_debt")

    class Meta:
        model = HousePurchase
        fields = ["project", "is_cancelled"]

    def filter_only_debt(self, queryset, name, value):
        if value:
            return queryset.filter(is_cancelled=False, agreed_price_uzs__gt=F("paid_uzs_agg"))
        return queryset


class HousePurchaseViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Sotib olingan uy"))
    _cancel_fn = staticmethod(cancel_house_purchase)
    serializer_class = HousePurchaseSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = HousePurchaseFilter
    search_fields = ["owner_name", "owner_phone", "house_address", "cadastral_number", "notes"]
    ordering_fields = ["id", "date", "owner_name", "project__name", "agreed_price_uzs", "paid_uzs_agg"]

    def get_queryset(self):
        qs = (
            HousePurchase.objects.select_related("project", "created_by", "doc_group")
            .annotate(
                paid_uzs_agg=Coalesce(
                    Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                    Decimal("0.00"),
                )
            )
            .order_by("-date", "-id")
        )
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        active_qs = queryset.filter(is_cancelled=False)
        agreed_agg = active_qs.aggregate(
            active_count=Count("id"),
            agreed=Coalesce(Sum("agreed_price_uzs"), Decimal("0.00")),
        )
        # Aggregate payments directly to avoid nested SUM(SUM(...)) across annotated HousePurchase rows
        paid = HousePurchasePayment.objects.filter(
            house_purchase__in=active_qs.values("id"),
            is_cancelled=False,
        ).aggregate(v=Coalesce(Sum("amount_uzs"), Decimal("0.00")))["v"]
        totals = {
            "active_count": agreed_agg["active_count"],
            "agreed_uzs": f"{agreed_agg['agreed']:.2f}",
            "paid_uzs": f"{paid:.2f}",
            "debt_uzs": f"{(agreed_agg['agreed'] - paid):.2f}",
        }
        return _list_with_totals(self, queryset, totals)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = create_house_purchase(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="HOUSE_PURCHASE",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[obj],
                user=request.user,
            )
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        return execute_batch_create(self, request, {}, create_house_purchase, doc_type="HOUSE_PURCHASE")

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_house_purchase(obj, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class HousePurchasePaymentFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = HousePurchasePayment
        fields = ["project", "house_purchase", "payment_method", "is_cancelled"]


class HousePurchasePaymentViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Uy to'lovi"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Uy to'lovi"
    serializer_class = HousePurchasePaymentSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = HousePurchasePaymentFilter
    search_fields = ["house_purchase__owner_name", "house_purchase__house_address", "notes"]
    ordering_fields = ["id", "date", "house_purchase__owner_name", "project__name", "amount_uzs"]

    def get_queryset(self):
        qs = HousePurchasePayment.objects.select_related("project", "house_purchase", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = create_house_purchase_payment(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="HOUSE_PAYMENT",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[obj],
                user=request.user,
            )
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        return execute_batch_create(self, request, {}, create_house_purchase_payment, doc_type="HOUSE_PAYMENT")

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Uy to'lovi")
        return Response(self.get_serializer(updated).data)


class ApartmentAllowanceFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = ApartmentAllowance
        fields = ["project", "house_purchase", "period_month", "payment_method", "is_cancelled"]


class ApartmentAllowanceViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Kvartira puli"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Kvartira puli"
    serializer_class = ApartmentAllowanceSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = ApartmentAllowanceFilter
    search_fields = ["recipient_name", "recipient_phone", "period_month", "notes"]
    ordering_fields = ["id", "date", "recipient_name", "period_month", "project__name", "amount_uzs"]

    def get_queryset(self):
        qs = ApartmentAllowance.objects.select_related("project", "house_purchase", "created_by", "doc_group").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        agg = queryset.filter(is_cancelled=False).aggregate(
            active_count=Count("id"),
            total=Coalesce(Sum("amount_uzs"), Decimal("0.00")),
            cash=Coalesce(Sum("amount_uzs", filter=Q(payment_method=PaymentMethod.CASH)), Decimal("0.00")),
            bank=Coalesce(
                Sum("amount_uzs", filter=Q(payment_method=PaymentMethod.BANK_TRANSFER)), Decimal("0.00")
            ),
        )
        totals = {
            "active_count": agg["active_count"],
            "total_uzs": f"{agg['total']:.2f}",
            "cash_uzs": f"{agg['cash']:.2f}",
            "bank_uzs": f"{agg['bank']:.2f}",
        }
        return _list_with_totals(self, queryset, totals)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = create_apartment_allowance(serializer.validated_data, request.user)
            from apps.warehouse.document_service import create_posted_group_for_records

            create_posted_group_for_records(
                doc_type="ALLOWANCE",
                header_data=dict(request.data) if isinstance(request.data, dict) else {},
                raw_rows=[dict(request.data) if isinstance(request.data, dict) else {}],
                records=[obj],
                user=request.user,
            )
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"])
    def batch(self, request):
        return execute_batch_create(self, request, {}, create_apartment_allowance, doc_type="ALLOWANCE")

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Kvartira puli")
        return Response(self.get_serializer(updated).data)


def _parse_optional_date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError:
        return None


class DashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        date_from = _parse_optional_date(request.query_params.get("date_from"))
        date_to = _parse_optional_date(request.query_params.get("date_to"))
        return Response(
            get_dashboard_summary(request.user, project_id=pid, date_from=date_from, date_to=date_to)
        )


class CategorySummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, code: str):
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(get_category_summary(request.user, code, project_id=pid))


class DailyExpensesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        target = _parse_optional_date(request.query_params.get("date")) or timezone.localdate()
        date_from = _parse_optional_date(request.query_params.get("date_from"))
        date_to = _parse_optional_date(request.query_params.get("date_to"))
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(
            get_daily_expenses(
                request.user,
                target,
                project_id=pid,
                date_from=date_from,
                date_to=date_to,
            )
        )


class MonthlyChartsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        raw_year = request.query_params.get("year")
        year = int(raw_year) if raw_year and raw_year.isdigit() else timezone.localdate().year
        project_id = request.query_params.get("project")
        pid = int(project_id) if project_id and project_id.isdigit() else None
        return Response(get_monthly_summary(request.user, year, project_id=pid))


class DirectorCashFlowFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = DirectorCashFlow
        fields = ["project", "direction", "payment_method", "director_user", "is_cancelled"]


class DirectorCashFlowViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Boshliq kassa"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Boshliq kassa amali"
    serializer_class = DirectorCashFlowSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = DirectorCashFlowFilter
    search_fields = ["director_name", "notes"]
    ordering_fields = ["id", "date", "director_name", "direction", "project__name", "amount_uzs"]

    def get_queryset(self):
        qs = DirectorCashFlow.objects.select_related("project", "director_user", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        active_qs = queryset.filter(is_cancelled=False)
        agg = active_qs.aggregate(
            active_count=Count("id"),
            taken=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.TAKE)), Decimal("0.00")),
            returned=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.RETURN)), Decimal("0.00")),
            cash_taken=Coalesce(
                Sum(
                    "amount_uzs",
                    filter=Q(direction=DirectorCashDirection.TAKE, payment_method=PaymentMethod.CASH),
                ),
                Decimal("0.00"),
            ),
            cash_returned=Coalesce(
                Sum(
                    "amount_uzs",
                    filter=Q(direction=DirectorCashDirection.RETURN, payment_method=PaymentMethod.CASH),
                ),
                Decimal("0.00"),
            ),
            bank_taken=Coalesce(
                Sum(
                    "amount_uzs",
                    filter=Q(direction=DirectorCashDirection.TAKE, payment_method=PaymentMethod.BANK_TRANSFER),
                ),
                Decimal("0.00"),
            ),
            bank_returned=Coalesce(
                Sum(
                    "amount_uzs",
                    filter=Q(direction=DirectorCashDirection.RETURN, payment_method=PaymentMethod.BANK_TRANSFER),
                ),
                Decimal("0.00"),
            ),
        )
        by_director = [
            {
                "director_name": row["director_name"],
                "taken_uzs": f"{row['taken']:.2f}",
                "returned_uzs": f"{row['returned']:.2f}",
                "held_uzs": f"{(row['taken'] - row['returned']):.2f}",
            }
            for row in active_qs.values("director_name")
            .annotate(
                taken=Coalesce(Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.TAKE)), Decimal("0.00")),
                returned=Coalesce(
                    Sum("amount_uzs", filter=Q(direction=DirectorCashDirection.RETURN)), Decimal("0.00")
                ),
            )
            .order_by("director_name")
        ]
        totals = {
            "active_count": agg["active_count"],
            "taken_uzs": f"{agg['taken']:.2f}",
            "returned_uzs": f"{agg['returned']:.2f}",
            "held_uzs": f"{(agg['taken'] - agg['returned']):.2f}",
            "cash_net_uzs": f"{(agg['cash_taken'] - agg['cash_returned']):.2f}",
            "bank_net_uzs": f"{(agg['bank_taken'] - agg['bank_returned']):.2f}",
            "by_director": by_director,
        }
        return _list_with_totals(self, queryset, totals)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_director_cash_flow(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Boshliq kassa")
        return Response(self.get_serializer(updated).data)


class DebtorFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")
    only_debt = django_filters.BooleanFilter(method="filter_only_debt")

    class Meta:
        model = Debtor
        fields = ["project", "is_cancelled"]

    def filter_only_debt(self, queryset, name, value):
        if value:
            return queryset.filter(is_cancelled=False, total_debt_uzs__gt=F("paid_uzs_agg"))
        return queryset


class DebtorViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Qarzdor"))
    _cancel_fn = staticmethod(cancel_debtor)
    serializer_class = DebtorSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = DebtorFilter
    search_fields = ["debtor_name", "phone", "reason", "notes"]
    ordering_fields = ["id", "date", "debtor_name", "project__name", "total_debt_uzs", "paid_uzs_agg"]

    def get_queryset(self):
        qs = (
            Debtor.objects.select_related("project", "created_by")
            .annotate(
                paid_uzs_agg=Coalesce(
                    Sum("payments__amount_uzs", filter=Q(payments__is_cancelled=False)),
                    Decimal("0.00"),
                )
            )
            .order_by("-date", "-id")
        )
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        active_qs = queryset.filter(is_cancelled=False)
        debt_agg = active_qs.aggregate(
            active_count=Count("id"),
            total=Coalesce(Sum("total_debt_uzs"), Decimal("0.00")),
        )
        paid = DebtorPayment.objects.filter(
            debtor__in=active_qs.values("id"),
            is_cancelled=False,
        ).aggregate(v=Coalesce(Sum("amount_uzs"), Decimal("0.00")))["v"]
        totals = {
            "active_count": debt_agg["active_count"],
            "total_uzs": f"{debt_agg['total']:.2f}",
            "paid_uzs": f"{paid:.2f}",
            "remaining_uzs": f"{(debt_agg['total'] - paid):.2f}",
        }
        return _list_with_totals(self, queryset, totals)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_debtor(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_debtor(obj, request.user, s.validated_data["cancel_reason"])
        return Response(self.get_serializer(updated).data)


class DebtorPaymentFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = DebtorPayment
        fields = ["project", "debtor", "payment_method", "is_cancelled"]


class DebtorPaymentViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Qarzdor to'lovi"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Qarzdor to'lovi"
    serializer_class = DebtorPaymentSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = DebtorPaymentFilter
    search_fields = ["debtor__debtor_name", "debtor__reason", "notes"]
    ordering_fields = ["id", "date", "debtor__debtor_name", "project__name", "amount_uzs"]

    def get_queryset(self):
        qs = DebtorPayment.objects.select_related("project", "debtor", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_debtor_payment(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(obj, request.user, s.validated_data["cancel_reason"], "Qarzdor to'lovi")
        return Response(self.get_serializer(updated).data)


class OpeningSupplierDebtFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="date", lookup_expr="lte")

    class Meta:
        model = OpeningSupplierDebt
        fields = ["project", "supplier", "category", "is_cancelled"]


class OpeningSupplierDebtViewSet(AdminCrudTransactionMixin, viewsets.ModelViewSet):
    _update_fn = staticmethod(lambda obj, data, user: update_finance_record(obj, data, user, "Boshlang'ich qarz"))
    _cancel_fn = staticmethod(cancel_finance_record)
    _cancel_label = "Boshlang'ich yetkazib beruvchi qarzi"
    serializer_class = OpeningSupplierDebtSerializer
    permission_classes = [TransactionalRecordPermission]
    filterset_class = OpeningSupplierDebtFilter
    search_fields = ["supplier__name", "category__name", "notes"]
    ordering_fields = ["id", "date", "supplier__name", "project__name", "amount_uzs"]

    def get_queryset(self):
        qs = OpeningSupplierDebt.objects.select_related("project", "supplier", "category", "created_by").all()
        return scope_queryset(qs, self.request.user, project_field="project", operator_own_only=True)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        obj = create_opening_supplier_debt(serializer.validated_data, request.user)
        return Response(self.get_serializer(obj).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        obj = self.get_object()
        s = CancelReasonSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        updated = cancel_finance_record(
            obj, request.user, s.validated_data["cancel_reason"], "Boshlang'ich yetkazib beruvchi qarzi"
        )
        return Response(self.get_serializer(updated).data)


class GlobalSearchView(APIView):
    """Unified Ctrl+K live server search across 1C documents, suppliers, materials, debtors, brigades."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        if len(q) < 2:
            return Response({"results": []})

        from apps.warehouse.models import DocumentGroup, Material, MaterialIncome, Supplier

        DOC_TAB_MAP = {
            "INCOME": "income",
            "EXPENSE": "expense",
            "TRANSFER": "transfer",
            "PAYMENT": "payment",
            "PAYROLL": "payroll",
            "EXTRA": "payroll",
            "REVENUE": "revenue",
            "HOUSE_PURCHASE": "houses",
            "HOUSE_PAYMENT": "houses",
            "ALLOWANCE": "rent",
        }
        items: list[dict] = []

        from apps.users.models import UserRole

        base_docs = DocumentGroup.objects.select_related("project", "secondary_project").filter(is_cancelled=False)
        if request.user.role == UserRole.PROJECT_MANAGER:
            allowed_ids = list(request.user.assigned_projects.values_list("id", flat=True))
            docs_qs = base_docs.filter(Q(project_id__in=allowed_ids) | Q(secondary_project_id__in=allowed_ids))
        else:
            docs_qs = scope_queryset(base_docs, request.user, project_field="project", operator_own_only=True)
        docs_qs = docs_qs.filter(Q(doc_number__icontains=q) | Q(notes__icontains=q))[:5]
        for d in docs_qs:
            tab = DOC_TAB_MAP.get(d.doc_type, "income")
            items.append(
                {
                    "kind": "document",
                    "id": d.id,
                    "title": f"{d.doc_number} ({d.get_doc_type_display()})",
                    "subtitle": f"{d.project.name if d.project else ''} · {d.date.isoformat()} · {d.get_status_display()}",
                    "route": f"/operator-desk?tab={tab}&doc_group={d.id}",
                }
            )

        inc_qs = scope_queryset(
            MaterialIncome.objects.select_related("project", "supplier", "material").filter(is_cancelled=False),
            request.user,
            project_field="project",
            operator_own_only=True,
        ).filter(
            Q(invoice_number__icontains=q)
            | Q(supplier__name__icontains=q)
            | Q(material__name__icontains=q)
        )[:5]
        for inc in inc_qs:
            items.append(
                {
                    "kind": "income",
                    "id": inc.id,
                    "title": f"Kirim #{inc.id}: {inc.material.name}",
                    "subtitle": f"{inc.supplier.name} · {inc.project.name} · {inc.date.isoformat()}",
                    "route": f"/operator-desk?tab=income&doc={inc.id}",
                }
            )

        for sup in Supplier.objects.filter(is_cancelled=False, name__icontains=q)[:4]:
            items.append(
                {
                    "kind": "supplier",
                    "id": sup.id,
                    "title": sup.name,
                    "subtitle": sup.phone or "Yetkazib beruvchi",
                    "route": "/admin-panel?section=suppliers",
                }
            )

        for mat in Material.objects.select_related("category").filter(is_cancelled=False).filter(
            Q(name__icontains=q) | Q(specs__icontains=q)
        )[:4]:
            items.append(
                {
                    "kind": "material",
                    "id": mat.id,
                    "title": mat.name,
                    "subtitle": f"{mat.category.name} ({mat.unit})",
                    "route": f"/materials/{mat.category.code}",
                }
            )

        deb_qs = scope_queryset(
            Debtor.objects.select_related("project").filter(is_cancelled=False),
            request.user,
            project_field="project",
            operator_own_only=True,
        ).filter(Q(debtor_name__icontains=q) | Q(reason__icontains=q))[:4]
        for deb in deb_qs:
            items.append(
                {
                    "kind": "debtor",
                    "id": deb.id,
                    "title": deb.debtor_name,
                    "subtitle": f"Qarzdor · {deb.project.name}",
                    "route": "/opening-balances?tab=debtors",
                }
            )

        brigade_qs = Brigade.objects.filter(is_cancelled=False, name__icontains=q)
        if getattr(request.user, "role", None) == "PROJECT_MANAGER":
            allowed_ids = list(request.user.assigned_projects.values_list("id", flat=True))
            brigade_qs = brigade_qs.filter(Q(project_id__in=allowed_ids) | Q(project__isnull=True))
        for br in brigade_qs[:3]:
            items.append(
                {
                    "kind": "brigade",
                    "id": br.id,
                    "title": br.name,
                    "subtitle": br.leader_name or "Brigada",
                    "route": "/payroll",
                }
            )

        return Response({"results": items[:20]})
