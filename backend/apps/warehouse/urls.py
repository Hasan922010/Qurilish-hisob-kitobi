from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.warehouse.views import (
    MaterialCategoryViewSet,
    MaterialExpenseViewSet,
    MaterialIncomeViewSet,
    MaterialTransferViewSet,
    MaterialViewSet,
    OpeningStockViewSet,
    ProjectStockViewSet,
    SupplierViewSet,
)

router = DefaultRouter()
router.register("suppliers", SupplierViewSet, basename="supplier")
router.register("categories", MaterialCategoryViewSet, basename="material-category")
router.register("materials", MaterialViewSet, basename="material")
router.register("incomes", MaterialIncomeViewSet, basename="material-income")
router.register("expenses", MaterialExpenseViewSet, basename="material-expense")
router.register("transfers", MaterialTransferViewSet, basename="material-transfer")
router.register("stocks", ProjectStockViewSet, basename="project-stock")
router.register("opening-stocks", OpeningStockViewSet, basename="opening-stock")

urlpatterns = [
    path("", include(router.urls)),
]
