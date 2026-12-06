from django.contrib import admin
from apps.warehouse.models import (
    Material,
    MaterialCategory,
    MaterialExpense,
    MaterialIncome,
    MaterialTransfer,
    ProjectStock,
    Supplier,
)

for m in (Supplier, MaterialCategory, Material, MaterialIncome, MaterialExpense, MaterialTransfer, ProjectStock):
    admin.site.register(m)
