from django.urls import path
from apps.reports.views import ExcelExportView, PdfExportView

urlpatterns = [
    path("export/excel/", ExcelExportView.as_view(), name="export-excel"),
    path("export/pdf/", PdfExportView.as_view(), name="export-pdf"),
]
