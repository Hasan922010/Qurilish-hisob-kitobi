from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.finance.views import (
    ApartmentAllowanceViewSet,
    CategorySummaryView,
    DailyExpensesView,
    DashboardSummaryView,
    HousePurchasePaymentViewSet,
    HousePurchaseViewSet,
    MonthlyChartsView,
    ProjectExpenseViewSet,
    ProjectRevenueViewSet,
    SupplierPaymentViewSet,
    WorkerPayrollViewSet,
)

router = DefaultRouter()
router.register("supplier-payments", SupplierPaymentViewSet, basename="supplier-payment")
router.register("payroll", WorkerPayrollViewSet, basename="worker-payroll")
router.register("expenses", ProjectExpenseViewSet, basename="project-expense")
router.register("revenues", ProjectRevenueViewSet, basename="project-revenue")
router.register("house-purchases", HousePurchaseViewSet, basename="house-purchase")
router.register("house-purchase-payments", HousePurchasePaymentViewSet, basename="house-purchase-payment")
router.register("apartment-allowances", ApartmentAllowanceViewSet, basename="apartment-allowance")

urlpatterns = [
    path("dashboard/", DashboardSummaryView.as_view(), name="dashboard-summary"),
    path("category-summary/<str:code>/", CategorySummaryView.as_view(), name="category-summary"),
    path("daily-expenses/", DailyExpensesView.as_view(), name="daily-expenses"),
    path("monthly-charts/", MonthlyChartsView.as_view(), name="monthly-charts"),
    path("", include(router.urls)),
]
