from rest_framework import serializers
from apps.finance.models import (
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)


class SupplierPaymentSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    supplier_name = serializers.CharField(source="supplier.name", read_only=True)
    category_code = serializers.CharField(source="category.code", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = SupplierPayment
        fields = [
            "id",
            "project",
            "project_name",
            "supplier",
            "supplier_name",
            "material_income",
            "category",
            "category_code",
            "category_name",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class WorkerPayrollSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    debt_uzs = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = WorkerPayroll
        fields = [
            "id",
            "project",
            "project_name",
            "worker_or_brigade_name",
            "work_description",
            "accrued_amount_uzs",
            "paid_amount_uzs",
            "debt_uzs",
            "currency",
            "exchange_rate",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_debt_uzs(self, obj):
        if obj.is_cancelled:
            return "0.00"
        return f"{(obj.accrued_amount_uzs - obj.paid_amount_uzs):.2f}"

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class ProjectExpenseSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    category_display = serializers.CharField(source="get_category_display", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ProjectExpense
        fields = [
            "id",
            "project",
            "project_name",
            "category",
            "category_display",
            "title",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""


class ProjectRevenueSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", read_only=True)
    source_type_display = serializers.CharField(source="get_source_type_display", read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ProjectRevenue
        fields = [
            "id",
            "project",
            "project_name",
            "source_type",
            "source_type_display",
            "payer_name",
            "apartment_info",
            "amount",
            "currency",
            "exchange_rate",
            "amount_uzs",
            "payment_method",
            "date",
            "notes",
            "is_cancelled",
            "cancel_reason",
            "cancelled_at",
            "created_at",
            "created_by_name",
        ]
        read_only_fields = ["amount_uzs", "is_cancelled", "cancel_reason", "cancelled_at", "created_at"]

    def get_created_by_name(self, obj):
        return (obj.created_by.full_name or obj.created_by.username) if obj.created_by else ""
