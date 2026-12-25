from django.db import transaction
from django.db.models import Q
from rest_framework import viewsets
from apps.base import soft_archive_catalog
from apps.finance.models import (
    ApartmentAllowance,
    Debtor,
    DirectorCashFlow,
    HousePurchase,
    OpeningSupplierDebt,
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.projects.models import ConstructionProject
from apps.projects.serializers import ConstructionProjectSerializer
from apps.users.permissions import CatalogPermission, scope_queryset
from apps.warehouse.models import (
    DocumentGroup,
    InventoryAudit,
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ProjectStock,
)


class ConstructionProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ConstructionProjectSerializer
    permission_classes = [CatalogPermission]
    filterset_fields = ["status"]
    search_fields = ["name", "code", "address"]

    def get_queryset(self):
        qs = ConstructionProject.objects.filter(is_cancelled=False)
        return scope_queryset(qs, self.request.user, project_field="self", operator_own_only=False)

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        proj = ConstructionProject.objects.select_for_update().get(pk=self.get_object().pk)
        has_links = (
            ProjectStock.objects.filter(project=proj, quantity_remaining__gt=0).exists()
            or MaterialIncome.objects.filter(project=proj, is_cancelled=False).exists()
            or MaterialExpense.objects.filter(project=proj, is_cancelled=False).exists()
            or MaterialReturn.objects.filter(project=proj, is_cancelled=False).exists()
            or InventoryAudit.objects.filter(project=proj, is_cancelled=False).exists()
            or DocumentGroup.objects.filter(
                Q(project=proj) | Q(secondary_project=proj), is_cancelled=False
            ).exists()
            or OpeningStock.objects.filter(project=proj, is_cancelled=False).exists()
            or MaterialTransfer.objects.filter(
                Q(from_project=proj) | Q(to_project=proj), is_cancelled=False
            ).exists()
            or SupplierPayment.objects.filter(project=proj, is_cancelled=False).exists()
            or WorkerPayroll.objects.filter(project=proj, is_cancelled=False).exists()
            or ProjectExpense.objects.filter(project=proj, is_cancelled=False).exists()
            or ProjectRevenue.objects.filter(project=proj, is_cancelled=False).exists()
            or HousePurchase.objects.filter(project=proj, is_cancelled=False).exists()
            or ApartmentAllowance.objects.filter(project=proj, is_cancelled=False).exists()
            or DirectorCashFlow.objects.filter(project=proj, is_cancelled=False).exists()
            or Debtor.objects.filter(project=proj, is_cancelled=False).exists()
            or OpeningSupplierDebt.objects.filter(project=proj, is_cancelled=False).exists()
        )
        return soft_archive_catalog(
            proj,
            request.user,
            has_links,
            "Bu loyihada faol hujjatlar yoki ombor qoldig'i mavjud, avval ularni bekor qiling.",
        )
