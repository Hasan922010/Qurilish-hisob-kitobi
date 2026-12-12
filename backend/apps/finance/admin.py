from django.contrib import admin
from apps.finance.models import ExpenseType, ProjectExpense, ProjectRevenue, SupplierPayment, WorkerPayroll

for m in (ExpenseType, SupplierPayment, WorkerPayroll, ProjectExpense, ProjectRevenue):
    admin.site.register(m)
