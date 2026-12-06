from datetime import date
from decimal import Decimal

from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.base import Currency, PaymentMethod
from apps.finance.models import SupplierPayment
from apps.projects.models import ConstructionProject
from apps.users.models import User, UserRole
from apps.warehouse.models import (
    Material,
    MaterialCategory,
    MaterialIncome,
    ProjectStock,
    Supplier,
)


class QurilishERPTests(TestCase):
    def setUp(self):
        self.proj_a = ConstructionProject.objects.create(
            name="Chilonzor 12", code="CH-12", start_date=date(2026, 1, 1), budget_limit=Decimal("1000000000.00")
        )
        self.proj_b = ConstructionProject.objects.create(
            name="Yunusobod 16", code="YN-16", start_date=date(2026, 1, 1), budget_limit=Decimal("2000000000.00")
        )

        self.superadmin = User.objects.create_user("sa", password="password123", role=UserRole.SUPERADMIN, full_name="Super")
        self.operator = User.objects.create_user("op", password="password123", role=UserRole.OPERATOR, full_name="Oper")
        self.director = User.objects.create_user("dir", password="password123", role=UserRole.DIRECTOR, full_name="Dir")
        self.prorab = User.objects.create_user("pm", password="password123", role=UserRole.PROJECT_MANAGER, full_name="Prorab")
        self.prorab.assigned_projects.set([self.proj_a])

        self.cat_beton = MaterialCategory.objects.create(code="BETON", name="Beton", unit_label="kub", display_order=1)
        self.mat_beton = Material.objects.create(
            category=self.cat_beton, name="Beton M350", unit="kub", min_stock_alert=Decimal("10.00")
        )
        self.supplier = Supplier.objects.create(name="Beton Zavod")

        self.client = APIClient()

    def _auth(self, user):
        self.client.force_authenticate(user=user)

    def test_income_creates_stock_and_linked_payment_and_reverts_safely(self):
        self._auth(self.operator)
        res = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "40.00",
                "unit_price": "800000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "paid_amount_uzs": "25000000.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        income_id = res.data["id"]

        # Stock incremented to 40, linked payment created for 25M
        stock = ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton)
        self.assertEqual(stock.quantity_remaining, Decimal("40.00"))
        self.assertEqual(SupplierPayment.objects.filter(material_income_id=income_id, is_cancelled=False).count(), 1)

        # Physical DELETE must be blocked (403)
        del_res = self.client.delete(f"/api/warehouse/incomes/{income_id}/")
        self.assertEqual(del_res.status_code, status.HTTP_403_FORBIDDEN)

        # Consume 15 kub via MaterialExpense
        exp_res = self.client.post(
            "/api/warehouse/expenses/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "quantity": "15.00",
                "block_or_floor": "A-blok 2-qavat",
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(exp_res.status_code, status.HTTP_201_CREATED)
        exp_id = exp_res.data["id"]

        # Attempt to cancel income (40 kub) when only 25 kub remain -> MUST fail!
        bad_cancel = self.client.post(
            f"/api/warehouse/incomes/{income_id}/cancel/",
            {"cancel_reason": "Xato kiritilgan"},
            format="json",
        )
        self.assertEqual(bad_cancel.status_code, status.HTTP_400_BAD_REQUEST)

        # Cancel the expense first -> stock restored to 40 kub
        ok_exp_cancel = self.client.post(
            f"/api/warehouse/expenses/{exp_id}/cancel/",
            {"cancel_reason": "Noto'g'ri blok"},
            format="json",
        )
        self.assertEqual(ok_exp_cancel.status_code, status.HTTP_200_OK)
        stock.refresh_from_db()
        self.assertEqual(stock.quantity_remaining, Decimal("40.00"))

        # Now cancelling income succeeds -> stock=0 and linked payment cancelled
        ok_inc_cancel = self.client.post(
            f"/api/warehouse/incomes/{income_id}/cancel/",
            {"cancel_reason": "Dublikat nakladnoy"},
            format="json",
        )
        self.assertEqual(ok_inc_cancel.status_code, status.HTTP_200_OK)
        stock.refresh_from_db()
        self.assertEqual(stock.quantity_remaining, Decimal("0.00"))
        self.assertEqual(SupplierPayment.objects.filter(material_income_id=income_id, is_cancelled=False).count(), 0)
        self.assertEqual(SupplierPayment.objects.filter(material_income_id=income_id, is_cancelled=True).count(), 1)

    def test_material_transfer_atomic_and_insufficient_stock_rejected(self):
        self._auth(self.operator)
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "30.00",
                "unit_price": "800000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "paid_amount_uzs": "0.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-06",
            },
            format="json",
        )

        # Transfer more than available -> 400
        fail_tr = self.client.post(
            "/api/warehouse/transfers/",
            {
                "from_project": self.proj_a.id,
                "to_project": self.proj_b.id,
                "material": self.mat_beton.id,
                "quantity": "50.00",
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(fail_tr.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid transfer of 10 kub from A -> B
        ok_tr = self.client.post(
            "/api/warehouse/transfers/",
            {
                "from_project": self.proj_a.id,
                "to_project": self.proj_b.id,
                "material": self.mat_beton.id,
                "quantity": "10.00",
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(ok_tr.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton).quantity_remaining, Decimal("20.00"))
        self.assertEqual(ProjectStock.objects.get(project=self.proj_b, material=self.mat_beton).quantity_remaining, Decimal("10.00"))

        # Revert transfer restores 30 and 0
        cancel_tr = self.client.post(
            f"/api/warehouse/transfers/{ok_tr.data['id']}/cancel/",
            {"cancel_reason": "Bekor qilindi"},
            format="json",
        )
        self.assertEqual(cancel_tr.status_code, status.HTTP_200_OK)
        self.assertEqual(ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton).quantity_remaining, Decimal("30.00"))
        self.assertEqual(ProjectStock.objects.get(project=self.proj_b, material=self.mat_beton).quantity_remaining, Decimal("0.00"))

    def test_rbac_enforcement_and_dashboard_16_cards(self):
        # Director cannot create material income (read-only)
        self._auth(self.director)
        res = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "500000.00",
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # Operator creates income in USD (currency conversion check)
        self._auth(self.operator)
        res_usd = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "100.00",
                "currency": Currency.USD,
                "exchange_rate": "12500.00",
                "paid_amount_uzs": "5000000.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(res_usd.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(res_usd.data["total_price_uzs"]), Decimal("12500000.00"))

        # Prorab can see proj_a dashboard, CANNOT query proj_b dashboard
        self._auth(self.prorab)
        ok_dash = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}")
        self.assertEqual(ok_dash.status_code, status.HTTP_200_OK)
        self.assertEqual(len(ok_dash.data["cards"]), 16)
        beton_card = ok_dash.data["cards"][0]
        self.assertEqual(beton_card["code"], "BETON")
        self.assertEqual(beton_card["paid_uzs"], "5000000.00")
        self.assertEqual(beton_card["debt_uzs"], "7500000.00")

        forbidden_dash = self.client.get(f"/api/finance/dashboard/?project={self.proj_b.id}")
        self.assertEqual(forbidden_dash.status_code, status.HTTP_403_FORBIDDEN)

        # Excel & PDF exports work
        self._auth(self.director)
        xls = self.client.get("/api/reports/export/excel/?report=dashboard")
        self.assertEqual(xls.status_code, status.HTTP_200_OK)
        self.assertIn("spreadsheetml", xls["Content-Type"])
        pdf = self.client.get("/api/reports/export/pdf/?report=dashboard")
        self.assertEqual(pdf.status_code, status.HTTP_200_OK)
        self.assertEqual(pdf["Content-Type"], "application/pdf")

    def test_seed_data_command_is_idempotent(self):
        call_command("seed_data")
        first_count = MaterialIncome.objects.count()
        self.assertGreater(first_count, 20)
        call_command("seed_data")
        self.assertEqual(MaterialIncome.objects.count(), first_count)
