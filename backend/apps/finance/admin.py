from django.contrib import admin
from apps.finance.models import ProjectExpense, ProjectRevenue, SupplierPayment, WorkerPayroll

for m in (SupplierPayment, WorkerPayroll, ProjectExpense, ProjectRevenue):
    admin.site.register(m)
