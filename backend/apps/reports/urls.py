from django.urls import path
from apps.reports.views import AccountingReportView, ExcelExportView, PdfExportView

urlpatterns = [
    path("accounting/", AccountingReportView.as_view(), name="accounting-report"),
    path("export/excel/", ExcelExportView.as_view(), name="export-excel"),
    path("export/pdf/", PdfExportView.as_view(), name="export-pdf"),
]
