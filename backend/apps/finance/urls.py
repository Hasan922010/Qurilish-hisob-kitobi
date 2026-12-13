from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.finance.views import (
    ApartmentAllowanceViewSet,
    BrigadeViewSet,
    CategorySummaryView,
    DailyExpensesView,
    DashboardSummaryView,
    DebtorPaymentViewSet,
    DebtorViewSet,
    DirectorCashFlowViewSet,
    ExpenseTypeViewSet,
    GlobalSearchView,
    HousePurchasePaymentViewSet,
    HousePurchaseViewSet,
    MonthlyChartsView,
    OpeningSupplierDebtViewSet,
    ProjectExpenseViewSet,
    ProjectRevenueViewSet,
    SupplierPaymentViewSet,
    WorkerPayrollViewSet,
)

router = DefaultRouter()
router.register("supplier-payments", SupplierPaymentViewSet, basename="supplier-payment")
router.register("brigades", BrigadeViewSet, basename="brigade")
router.register("payroll", WorkerPayrollViewSet, basename="worker-payroll")
router.register("expense-types", ExpenseTypeViewSet, basename="expense-type")
router.register("expenses", ProjectExpenseViewSet, basename="project-expense")
router.register("revenues", ProjectRevenueViewSet, basename="project-revenue")
router.register("house-purchases", HousePurchaseViewSet, basename="house-purchase")
router.register("house-purchase-payments", HousePurchasePaymentViewSet, basename="house-purchase-payment")
router.register("apartment-allowances", ApartmentAllowanceViewSet, basename="apartment-allowance")
router.register("director-cash", DirectorCashFlowViewSet, basename="director-cash")
router.register("debtors", DebtorViewSet, basename="debtor")
router.register("debtor-payments", DebtorPaymentViewSet, basename="debtor-payment")
router.register("opening-supplier-debts", OpeningSupplierDebtViewSet, basename="opening-supplier-debt")

urlpatterns = [
    path("dashboard/", DashboardSummaryView.as_view(), name="dashboard-summary"),
    path("category-summary/<str:code>/", CategorySummaryView.as_view(), name="category-summary"),
    path("daily-expenses/", DailyExpensesView.as_view(), name="daily-expenses"),
    path("monthly-charts/", MonthlyChartsView.as_view(), name="monthly-charts"),
    path("global-search/", GlobalSearchView.as_view(), name="global-search"),
    path("", include(router.urls)),
]
