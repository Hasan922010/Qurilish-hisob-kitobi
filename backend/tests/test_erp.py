import asyncio
from datetime import date
from decimal import Decimal
import io
from unittest.mock import AsyncMock, MagicMock, patch

from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.cache import cache
from django.core.management import call_command
from django.db import connections
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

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
from config.asgi import application as asgi_app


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

    def tearDown(self):
        cache.clear()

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
        # 1 dynamic MaterialCategory (BETON) + 1 FOOD card + 1 OPENING_EXPENSE + 9 finance/payroll/extra/housing/director/debtors cards = 12
        self.assertEqual(len(ok_dash.data["cards"]), 12)
        beton_card = ok_dash.data["cards"][0]
        self.assertEqual(beton_card["code"], "BETON")
        self.assertEqual(beton_card["paid_uzs"], "5000000.00")
        self.assertEqual(beton_card["debt_uzs"], "7500000.00")
        self.assertEqual(ok_dash.data["summary_totals"]["materials_count"], 1)
        self.assertEqual(ok_dash.data["summary_totals"]["materials_debt_uzs"], "7500000.00")

        # Adding a new MaterialCategory dynamically appears in dashboard without code changes
        MaterialCategory.objects.create(code="KABEL", name="Elektr kabeli", unit_label="metr", display_order=20)
        dash_after = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}").data
        self.assertEqual(dash_after["summary_totals"]["materials_count"], 2)
        self.assertIn("KABEL", [c["code"] for c in dash_after["cards"]])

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

    def test_operator_isolation_and_double_cancel_blocked(self):
        operator_b = User.objects.create_user("op2", password="password123", role=UserRole.OPERATOR, full_name="Oper 2")
        self._auth(self.operator)
        inc = self.client.post(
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
        self.assertEqual(inc.status_code, status.HTTP_201_CREATED)
        inc_id = inc.data["id"]

        # Operator B cannot see or cancel Operator A's entry
        self._auth(operator_b)
        list_b = self.client.get("/api/warehouse/incomes/")
        self.assertEqual(list_b.data["count"], 0)
        cancel_b = self.client.post(f"/api/warehouse/incomes/{inc_id}/cancel/", {"cancel_reason": "Boshqa op"}, format="json")
        self.assertEqual(cancel_b.status_code, status.HTTP_404_NOT_FOUND)

        # Operator A cancels once -> 200; second cancel -> 400 (stock stays 0, never negative)
        self._auth(self.operator)
        self.assertEqual(
            self.client.post(f"/api/warehouse/incomes/{inc_id}/cancel/", {"cancel_reason": "Xato"}, format="json").status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.post(f"/api/warehouse/incomes/{inc_id}/cancel/", {"cancel_reason": "Takror"}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton).quantity_remaining, Decimal("0.00"))

    def test_finance_cash_bank_math_usd_payroll_and_report_fixes(self):
        self._auth(self.operator)
        # 1. Revenue: 100M CASH + 200M BANK_TRANSFER
        self.client.post(
            "/api/finance/revenues/",
            {
                "project": self.proj_a.id,
                "source_type": "APARTMENT_SALE",
                "payer_name": "Xaridor 1",
                "amount": "100000000.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-06",
            },
            format="json",
        )
        self.client.post(
            "/api/finance/revenues/",
            {
                "project": self.proj_a.id,
                "source_type": "INVESTOR",
                "payer_name": "Investor 1",
                "amount": "200000000.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": "2026-12-06",
            },
            format="json",
        )
        # 2. USD WorkerPayroll: 1000 USD accrued, 400 USD paid @ 12500 -> 12.5M accrued, 5M paid CASH
        wp = self.client.post(
            "/api/finance/payroll/",
            {
                "project": self.proj_a.id,
                "worker_or_brigade_name": "USD Brigada",
                "accrued_amount_uzs": "1000.00",
                "paid_amount_uzs": "400.00",
                "currency": Currency.USD,
                "exchange_rate": "12500.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-06",
            },
            format="json",
        )
        self.assertEqual(wp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(wp.data["accrued_amount_uzs"]), Decimal("12500000.00"))
        self.assertEqual(Decimal(wp.data["paid_amount_uzs"]), Decimal("5000000.00"))

        # 3. Material income (10M) with 2M paid on delivery + 3M follow-up linked SupplierPayment (BANK)
        inc = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "1000000.00",
                "paid_amount_uzs": "2000000.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": "2026-12-06",
            },
            format="json",
        )
        self.client.post(
            "/api/finance/supplier-payments/",
            {
                "project": self.proj_a.id,
                "supplier": self.supplier.id,
                "material_income": inc.data["id"],
                "category": self.cat_beton.id,
                "amount": "3000000.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": "2026-12-06",
            },
            format="json",
        )

        # Verify NAQD_PUL, SHOT_PUL, OPSHIY_SUMMA cards
        self._auth(self.director)
        dash = self.client.get("/api/finance/dashboard/").data
        cards = {c["code"]: c for c in dash["cards"]}
        self.assertEqual(cards["NAQD_PUL"]["expense_uzs"], "5000000.00")
        self.assertEqual(cards["NAQD_PUL"]["balance_uzs"], "95000000.00")
        self.assertEqual(cards["SHOT_PUL"]["expense_uzs"], "5000000.00")
        self.assertEqual(cards["SHOT_PUL"]["balance_uzs"], "195000000.00")
        self.assertEqual(cards["OPSHIY_SUMMA"]["net_balance_uzs"], "290000000.00")

        # Verify Material Excel export reflects BOTH initial 2M and follow-up 3M (= 5M paid, 5M debt)
        xls = self.client.get("/api/reports/export/excel/?report=material&category=BETON")
        self.assertEqual(xls.status_code, status.HTTP_200_OK)
        wb = load_workbook(io.BytesIO(xls.content))
        ws = wb.active
        self.assertEqual(ws.cell(row=4, column=9).value, 5000000.0)
        self.assertEqual(ws.cell(row=4, column=10).value, 5000000.0)

        # Bad ?date= returns 400 (not 500)
        bad_date = self.client.get("/api/reports/export/excel/?report=daily&date=2026-99-99")
        self.assertEqual(bad_date.status_code, status.HTTP_400_BAD_REQUEST)

        # Prorab requesting unassigned project on material export gets 403 (consistent with dashboard)
        self._auth(self.prorab)
        forb_mat = self.client.get(f"/api/reports/export/excel/?report=material&category=BETON&project={self.proj_b.id}")
        self.assertEqual(forb_mat.status_code, status.HTTP_403_FORBIDDEN)

    def test_login_throttle_and_broadcast_circuit_breaker(self):
        # 1. Login throttle trips at 11th request within 1 minute (429)
        cache.clear()
        self.client.force_authenticate(user=None)
        statuses = [
            self.client.post("/api/auth/login/", {"username": "nope", "password": "bad"}, format="json").status_code
            for _ in range(11)
        ]
        self.assertEqual(statuses[:10], [status.HTTP_401_UNAUTHORIZED] * 10)
        self.assertEqual(statuses[10], status.HTTP_429_TOO_MANY_REQUESTS)
        cache.clear()

        # 2. Redis broadcast circuit breaker trips after 3 failures and skips 4th call
        from apps.realtime import broadcast

        broadcast._reset_breaker()
        fake_layer = MagicMock()
        fake_layer.group_send.side_effect = ConnectionError("Redis down")

        with patch("apps.realtime.broadcast.get_channel_layer", return_value=fake_layer), patch(
            "apps.realtime.broadcast.transaction.on_commit", side_effect=lambda fn: fn()
        ):
            for i in range(4):
                broadcast.record_audit_and_broadcast(
                    user=self.operator,
                    action="CREATE",
                    model_name="Test",
                    object_id=i,
                    project=self.proj_a,
                    summary="test",
                )
        # 3 failures trip breaker; 4th push is short-circuited without calling group_send
        self.assertEqual(fake_layer.group_send.call_count, 3)
        broadcast._reset_breaker()

    def test_cookie_refresh_logout_blacklist_swagger_and_report_header_safety(self):
        cache.clear()
        self.client.force_authenticate(user=None)

        # 1. Swagger/OpenAPI requires authentication (no AllowAny leak)
        self.assertEqual(self.client.get("/api/schema/").status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(self.client.get("/api/docs/").status_code, status.HTTP_401_UNAUTHORIZED)

        # 2. Login sets HttpOnly cookie and omits refresh from JSON body
        login = self.client.post(
            "/api/auth/login/",
            {"username": "dir", "password": "password123"},
            format="json",
        )
        self.assertEqual(login.status_code, status.HTTP_200_OK)
        self.assertIn("access", login.data)
        self.assertNotIn("refresh", login.data)
        cookie = login.cookies.get("qurilish_refresh")
        self.assertIsNotNone(cookie)
        self.assertTrue(cookie["httponly"])
        first_refresh = cookie.value

        # 3. Refresh via HttpOnly cookie succeeds and rotates/blacklists first_refresh
        ref = self.client.post("/api/auth/refresh/", {}, format="json")
        self.assertEqual(ref.status_code, status.HTTP_200_OK)
        self.assertIn("access", ref.data)
        self.assertIn("user", ref.data)
        # Replaying rotated refresh token fails (blacklisted)
        replay = APIClient().post("/api/auth/refresh/", {"refresh": first_refresh}, format="json")
        self.assertEqual(replay.status_code, status.HTTP_401_UNAUTHORIZED)

        # 4. Logout blacklists current cookie refresh token
        current_refresh = ref.cookies["qurilish_refresh"].value
        out = self.client.post("/api/auth/logout/", {}, format="json")
        self.assertEqual(out.status_code, status.HTTP_200_OK)
        after_logout = APIClient().post("/api/auth/refresh/", {"refresh": current_refresh}, format="json")
        self.assertEqual(after_logout.status_code, status.HTTP_401_UNAUTHORIZED)

        # 5. Report export rejects injected category header param with 400
        self._auth(self.director)
        inj = self.client.get('/api/reports/export/excel/?report=material&category=BETON";filename=evil.html')
        self.assertEqual(inj.status_code, status.HTTP_400_BAD_REQUEST)

    def test_house_purchases_installments_apartment_allowances_and_accounting(self):
        self._auth(self.operator)
        today_str = timezone.localdate().isoformat()
        month_str = timezone.localdate().strftime("%Y-%m")

        # 1. Create a HousePurchase (500M agreed, 200M initial cash payment -> 300M debt)
        res = self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Karimov Botir",
                "owner_phone": "+998 90 555 11 22",
                "house_address": "Chilonzor 19, 5-hovli",
                "cadastral_number": "10:07:01:0005",
                "agreed_price": "500000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "200000000.00",
                "payment_method": "CASH",
                "date": today_str,
                "notes": "Snos shartnomasi",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        house_id = res.data["id"]
        self.assertEqual(Decimal(res.data["agreed_price_uzs"]), Decimal("500000000.00"))
        self.assertEqual(Decimal(res.data["paid_uzs"]), Decimal("200000000.00"))
        self.assertEqual(Decimal(res.data["debt_uzs"]), Decimal("300000000.00"))

        # 2. Add a second installment payment via Bank Transfer (100M -> debt becomes 200M)
        pay_res = self.client.post(
            "/api/finance/house-purchase-payments/",
            {
                "house_purchase": house_id,
                "amount": "100000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "BANK_TRANSFER",
                "date": today_str,
                "notes": "2-to'lov",
            },
            format="json",
        )
        self.assertEqual(pay_res.status_code, status.HTTP_201_CREATED)
        pay_id = pay_res.data["id"]

        # 3. Create an ApartmentAllowance linked to that house (auto-fills recipient if omitted)
        allow_res = self.client.post(
            "/api/finance/apartment-allowances/",
            {
                "project": self.proj_a.id,
                "house_purchase": house_id,
                "recipient_name": "",
                "period_month": month_str,
                "amount": "6000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": today_str,
                "notes": "Dekabr ijara puli",
            },
            format="json",
        )
        self.assertEqual(allow_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(allow_res.data["recipient_name"], "Karimov Botir")
        self.assertEqual(allow_res.data["recipient_phone"], "+998 90 555 11 22")
        allow_id = allow_res.data["id"]

        # 4. Verify Dashboard, Daily Expenses, Monthly Summary, and Reports include all of them
        self._auth(self.director)
        dash = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}").data
        st = dash["summary_totals"]
        self.assertEqual(st["houses_count"], 1)
        self.assertEqual(Decimal(st["houses_agreed_uzs"]), Decimal("500000000.00"))
        self.assertEqual(Decimal(st["houses_paid_uzs"]), Decimal("300000000.00"))
        self.assertEqual(Decimal(st["houses_debt_uzs"]), Decimal("200000000.00"))
        self.assertEqual(Decimal(st["apartment_allowance_uzs"]), Decimal("6000000.00"))
        self.assertEqual(Decimal(st["total_debt_uzs"]), Decimal("200000000.00"))

        cards = {c["code"]: c for c in dash["cards"]}
        self.assertEqual(Decimal(cards["NAQD_PUL"]["expense_uzs"]), Decimal("206000000.00"))
        self.assertEqual(Decimal(cards["SHOT_PUL"]["expense_uzs"]), Decimal("100000000.00"))
        self.assertEqual(Decimal(cards["OPSHIY_SUMMA"]["total_expense_uzs"]), Decimal("306000000.00"))

        daily = self.client.get(f"/api/finance/daily-expenses/?date={today_str}&project={self.proj_a.id}").data
        self.assertEqual(Decimal(daily["totals"]["cash_uzs"]), Decimal("206000000.00"))
        self.assertEqual(Decimal(daily["totals"]["bank_uzs"]), Decimal("100000000.00"))
        self.assertEqual(len(daily["items"]), 3)

        monthly = self.client.get(
            f"/api/finance/monthly-charts/?year={timezone.localdate().year}&project={self.proj_a.id}"
        ).data
        self.assertEqual(Decimal(monthly["totals"]["total_expense_uzs"]), Decimal("306000000.00"))

        # Reports Excel & PDF work for both new report types
        for rtype in ("houses", "allowances"):
            ex = self.client.get(f"/api/reports/export/excel/?report={rtype}&project={self.proj_a.id}")
            self.assertEqual(ex.status_code, status.HTTP_200_OK)
            pdf = self.client.get(f"/api/reports/export/pdf/?report={rtype}&project={self.proj_a.id}")
            self.assertEqual(pdf.status_code, status.HTTP_200_OK)

        # RBAC: Director cannot write
        self.assertEqual(
            self.client.post("/api/finance/apartment-allowances/", {}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # 5. Cancel the 2nd installment -> debt returns to 300M, bank expense drops to 0
        self._auth(self.operator)
        c_pay = self.client.post(
            f"/api/finance/house-purchase-payments/{pay_id}/cancel/",
            {"cancel_reason": "Xato summa"},
            format="json",
        )
        self.assertEqual(c_pay.status_code, status.HTTP_200_OK)
        house_list = self.client.get(f"/api/finance/house-purchases/?project={self.proj_a.id}").data["results"]
        self.assertEqual(Decimal(house_list[0]["debt_uzs"]), Decimal("300000000.00"))

        # 6. Cancel the HousePurchase -> atomically cancels initial linked payment too; allowance stays active
        c_house = self.client.post(
            f"/api/finance/house-purchases/{house_id}/cancel/",
            {"cancel_reason": "Kelishuv bekor"},
            format="json",
        )
        self.assertEqual(c_house.status_code, status.HTTP_200_OK)
        self._auth(self.director)
        dash_after = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}").data
        self.assertEqual(dash_after["summary_totals"]["houses_count"], 0)
        self.assertEqual(Decimal(dash_after["summary_totals"]["houses_paid_uzs"]), Decimal("0.00"))
        self.assertEqual(Decimal(dash_after["summary_totals"]["apartment_allowance_uzs"]), Decimal("6000000.00"))

        # Cancel allowance too -> cash expense returns to 0
        self._auth(self.operator)
        c_allow = self.client.post(
            f"/api/finance/apartment-allowances/{allow_id}/cancel/",
            {"cancel_reason": "Qayta rasmiylashtirish"},
            format="json",
        )
        self.assertEqual(c_allow.status_code, status.HTTP_200_OK)
        self._auth(self.director)
        dash_zero = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}").data
        cards_zero = {c["code"]: c for c in dash_zero["cards"]}
        self.assertEqual(Decimal(cards_zero["OPSHIY_SUMMA"]["total_expense_uzs"]), Decimal("0.00"))

    def test_init_production_creates_clean_catalog_without_demo_data(self):
        # Clear test fixtures to simulate a brand-new production database
        Material.objects.all().delete()
        MaterialCategory.objects.all().delete()
        Supplier.objects.all().delete()
        ConstructionProject.objects.all().delete()
        User.objects.all().delete()

        call_command("init_production", username="rootadmin", password="StrongRealPassword!99")
        self.assertEqual(MaterialCategory.objects.count(), 12)
        self.assertEqual(User.objects.count(), 1)
        admin_user = User.objects.get(username="rootadmin")
        self.assertEqual(admin_user.role, UserRole.SUPERADMIN)
        self.assertTrue(admin_user.check_password("StrongRealPassword!99"))
        self.assertEqual(ConstructionProject.objects.count(), 0)
        self.assertEqual(Supplier.objects.count(), 0)
        self.assertEqual(MaterialIncome.objects.count(), 0)

        # Running init_production again is idempotent and preserves existing password
        call_command("init_production", username="rootadmin", password="ShouldNotOverwrite!11")
        admin_user.refresh_from_db()
        self.assertEqual(MaterialCategory.objects.count(), 12)
        self.assertEqual(User.objects.count(), 1)
        self.assertTrue(admin_user.check_password("StrongRealPassword!99"))

    def test_profile_password_change_and_system_settings_policies(self):
        cache.clear()
        # 1. Self-service profile update (cannot escalate role)
        self._auth(self.operator)
        prof = self.client.patch(
            "/api/auth/me/",
            {"full_name": "Jasur Operator", "phone": "+998 90 777 88 99", "role": UserRole.SUPERADMIN},
            format="json",
        )
        self.assertEqual(prof.status_code, status.HTTP_200_OK)
        self.operator.refresh_from_db()
        self.assertEqual(self.operator.full_name, "Jasur Operator")
        self.assertEqual(self.operator.phone, "+998 90 777 88 99")
        self.assertEqual(self.operator.role, UserRole.OPERATOR)

        # 2. Password change rejects wrong old password, succeeds with right one, and revokes old refresh token
        self.client.force_authenticate(user=None)
        old_login = self.client.post(
            "/api/auth/login/",
            {"username": self.operator.username, "password": "password123"},
            format="json",
        )
        old_refresh = old_login.cookies["qurilish_refresh"].value
        self._auth(self.operator)

        bad_pwd = self.client.post(
            "/api/auth/change-password/",
            {"old_password": "wrongpassword", "new_password": "NewStrongPass!2026"},
            format="json",
        )
        self.assertEqual(bad_pwd.status_code, status.HTTP_400_BAD_REQUEST)

        short_pwd = self.client.post(
            "/api/auth/change-password/",
            {"old_password": "password123", "new_password": "short"},
            format="json",
        )
        self.assertEqual(short_pwd.status_code, status.HTTP_400_BAD_REQUEST)

        ok_pwd = self.client.post(
            "/api/auth/change-password/",
            {"old_password": "password123", "new_password": "NewStrongPass!2026"},
            format="json",
        )
        self.assertEqual(ok_pwd.status_code, status.HTTP_200_OK)
        # New cookie issued by change-password refreshes cleanly, while old refresh token is blacklisted
        new_cookie = ok_pwd.cookies.get("qurilish_refresh")
        self.assertIsNotNone(new_cookie)
        self.assertEqual(
            APIClient().post("/api/auth/refresh/", {"refresh": new_cookie.value}, format="json").status_code,
            status.HTTP_200_OK,
        )
        revoked_check = APIClient().post("/api/auth/refresh/", {"refresh": old_refresh}, format="json")
        self.assertEqual(revoked_check.status_code, status.HTTP_401_UNAUTHORIZED)

        self.client.force_authenticate(user=None)
        login_res = self.client.post(
            "/api/auth/login/",
            {"username": self.operator.username, "password": "NewStrongPass!2026"},
            format="json",
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)

        # 3. SystemSettings: Operator can GET (no system_info), cannot PATCH (403)
        self._auth(self.operator)
        get_op = self.client.get("/api/auth/settings/")
        self.assertEqual(get_op.status_code, status.HTTP_200_OK)
        self.assertNotIn("system_info", get_op.data)
        patch_op = self.client.patch("/api/auth/settings/", {"company_name": "Hacked"}, format="json")
        self.assertEqual(patch_op.status_code, status.HTTP_403_FORBIDDEN)

        # 4. Superadmin updates company_name, USD rate, and disables operator cancel
        self._auth(self.superadmin)
        patch_admin = self.client.patch(
            "/api/auth/settings/",
            {
                "company_name": "Yangi Qurilish MCHJ",
                "default_usd_rate": "12950.00",
                "allow_operator_cancel": False,
            },
            format="json",
        )
        self.assertEqual(patch_admin.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_admin.data["company_name"], "Yangi Qurilish MCHJ")
        self.assertEqual(Decimal(patch_admin.data["default_usd_rate"]), Decimal("12950.00"))
        self.assertIn("system_info", patch_admin.data)

        # Operator creates an expense, then cancel is blocked by allow_operator_cancel=False
        self._auth(self.operator)
        exp = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "EXTRA",
                "title": "Test",
                "amount": "100000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": "2026-04-10",
            },
            format="json",
        )
        self.assertEqual(exp.status_code, status.HTTP_201_CREATED)
        blocked_cancel = self.client.post(
            f"/api/finance/expenses/{exp.data['id']}/cancel/",
            {"cancel_reason": "Bekor"},
            format="json",
        )
        self.assertEqual(blocked_cancel.status_code, status.HTTP_403_FORBIDDEN)

        # Superadmin can still cancel
        self._auth(self.superadmin)
        admin_cancel = self.client.post(
            f"/api/finance/expenses/{exp.data['id']}/cancel/",
            {"cancel_reason": "Admin bekor qildi"},
            format="json",
        )
        self.assertEqual(admin_cancel.status_code, status.HTTP_200_OK)

    def test_test_mode_reset_data_and_real_mode_safety_guards(self):
        from apps.finance.models import ApartmentAllowance, HousePurchase, HousePurchasePayment, ProjectExpense

        # 1. Operator cannot call reset-data or load-demo (403)
        self._auth(self.operator)
        self.assertEqual(
            self.client.post("/api/auth/settings/reset-data/", {}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post("/api/auth/settings/load-demo/", {}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # 2. Default is Real Mode (is_test_mode=False); Superadmin enables Test Mode first
        self._auth(self.superadmin)
        self.assertFalse(self.client.get("/api/auth/settings/").data["is_test_mode"])
        self.assertEqual(
            self.client.patch("/api/auth/settings/", {"is_test_mode": True}, format="json").status_code,
            status.HTTP_200_OK,
        )

        # Create test operational records in Test Mode
        today_str = timezone.localdate().isoformat()
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "5.00",
                "unit_price": "500000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "1000000.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Test Owner",
                "house_address": "Test Street 1",
                "agreed_price": "300000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "100000000.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.client.post(
            "/api/finance/apartment-allowances/",
            {
                "project": self.proj_a.id,
                "recipient_name": "Test Tenant",
                "period_month": today_str[:7],
                "amount": "4000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.assertEqual(MaterialIncome.objects.count(), 1)
        self.assertEqual(HousePurchase.objects.count(), 1)
        self.assertEqual(HousePurchasePayment.objects.count(), 1)
        self.assertEqual(ApartmentAllowance.objects.count(), 1)

        # 3. Wrong password or wrong confirm text rejected (400)
        bad_pwd = self.client.post(
            "/api/auth/settings/reset-data/",
            {
                "scope": "transactions_only",
                "current_password": "wrong",
                "confirm_text": "TOZALASH",
                "switch_to_real_mode": False,
            },
            format="json",
        )
        self.assertEqual(bad_pwd.status_code, status.HTTP_400_BAD_REQUEST)
        bad_txt = self.client.post(
            "/api/auth/settings/reset-data/",
            {
                "scope": "transactions_only",
                "current_password": "password123",
                "confirm_text": "DELETE",
                "switch_to_real_mode": False,
            },
            format="json",
        )
        self.assertEqual(bad_txt.status_code, status.HTTP_400_BAD_REQUEST)

        # 4b. load-demo returns 400 when MaterialIncome already exists (no silent no-op)
        conflict_demo = self.client.post("/api/auth/settings/load-demo/", {}, format="json")
        self.assertEqual(conflict_demo.status_code, status.HTTP_400_BAD_REQUEST)

        # 4c. transactions_only reset wipes all transactions & stock, keeps projects/suppliers/materials/users
        r_tx = self.client.post(
            "/api/auth/settings/reset-data/",
            {
                "scope": "transactions_only",
                "current_password": "password123",
                "confirm_text": "TOZALASH",
                "switch_to_real_mode": False,
            },
            format="json",
        )
        self.assertEqual(r_tx.status_code, status.HTTP_200_OK)
        self.assertEqual(MaterialIncome.objects.count(), 0)
        self.assertEqual(ProjectStock.objects.count(), 0)
        self.assertEqual(HousePurchase.objects.count(), 0)
        self.assertEqual(HousePurchasePayment.objects.count(), 0)
        self.assertEqual(ApartmentAllowance.objects.count(), 0)
        self.assertEqual(SupplierPayment.objects.count(), 0)
        self.assertGreater(ConstructionProject.objects.count(), 0)
        self.assertGreater(Supplier.objects.count(), 0)
        self.assertGreater(Material.objects.count(), 0)

        # 5. Load demo in test mode; attach another user as created_by on a system category to verify no ProtectedError
        demo_res = self.client.post("/api/auth/settings/load-demo/", {}, format="json")
        self.assertEqual(demo_res.status_code, status.HTTP_200_OK)
        self.assertGreater(ProjectExpense.objects.count(), 0)
        MaterialCategory.objects.filter(is_system=True).update(created_by=self.operator)

        r_full = self.client.post(
            "/api/auth/settings/reset-data/",
            {
                "scope": "full_clean",
                "current_password": "password123",
                "confirm_text": "TOZALASH",
                "switch_to_real_mode": True,
            },
            format="json",
        )
        self.assertEqual(r_full.status_code, status.HTTP_200_OK)
        self.assertFalse(r_full.data["is_test_mode"])
        self.assertEqual(ConstructionProject.objects.count(), 0)
        self.assertEqual(Supplier.objects.count(), 0)
        self.assertEqual(Material.objects.count(), 0)
        self.assertEqual(ProjectExpense.objects.count(), 0)
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(User.objects.first().id, self.superadmin.id)

        # 6. Now in Real Mode (is_test_mode=False), reset-data & load-demo are blocked with 400
        blocked_reset = self.client.post(
            "/api/auth/settings/reset-data/",
            {
                "scope": "transactions_only",
                "current_password": "password123",
                "confirm_text": "TOZALASH",
                "switch_to_real_mode": True,
            },
            format="json",
        )
        self.assertEqual(blocked_reset.status_code, status.HTTP_400_BAD_REQUEST)
        blocked_demo = self.client.post("/api/auth/settings/load-demo/", {}, format="json")
        self.assertEqual(blocked_demo.status_code, status.HTTP_400_BAD_REQUEST)

    def test_operator_housing_idor_blocked_and_low_stock_alert_toggle(self):
        from apps.realtime import broadcast
        from apps.users.models import SystemSettings

        # 1. Operator A creates a HousePurchase; Operator B cannot attach payment or allowance to it
        op_b = User.objects.create_user("op_b", password="password123", role=UserRole.OPERATOR)
        today_str = timezone.localdate().isoformat()
        self._auth(self.operator)
        hp = self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Owner A",
                "house_address": "Addr 1",
                "agreed_price": "200000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "0.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.assertEqual(hp.status_code, status.HTTP_201_CREATED)

        self._auth(op_b)
        idor_pay = self.client.post(
            "/api/finance/house-purchase-payments/",
            {
                "house_purchase": hp.data["id"],
                "amount": "50000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.assertEqual(idor_pay.status_code, status.HTTP_403_FORBIDDEN)

        idor_allow = self.client.post(
            "/api/finance/apartment-allowances/",
            {
                "project": self.proj_a.id,
                "house_purchase": hp.data["id"],
                "recipient_name": "X",
                "amount": "3000000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.assertEqual(idor_allow.status_code, status.HTTP_403_FORBIDDEN)

        # 2. low_stock_alerts_enabled=False suppresses LOW_STOCK_ALERT group_send
        sys_s = SystemSettings.get_solo()
        sys_s.low_stock_alerts_enabled = False
        sys_s.save(update_fields=["low_stock_alerts_enabled"])

        broadcast._reset_breaker()
        fake_layer = MagicMock()
        fake_layer.group_send = AsyncMock()
        with patch("apps.realtime.broadcast.get_channel_layer", return_value=fake_layer), patch(
            "apps.realtime.broadcast.transaction.on_commit", side_effect=lambda fn: fn()
        ):
            broadcast.record_audit_and_broadcast(
                user=self.operator,
                action="CREATE",
                model_name="MaterialExpense",
                object_id=1,
                project=self.proj_a,
                summary="sarf",
                low_stock_alert={"project_id": self.proj_a.id, "material_name": "Beton", "remaining": "1", "unit": "kub"},
            )
        sent_types = [call.args[1]["payload"]["event_type"] for call in fake_layer.group_send.call_args_list]
        self.assertIn("NEW_TRANSACTION", sent_types)
        self.assertNotIn("LOW_STOCK_ALERT", sent_types)

        # 3. FlexiblePagination honors ?page_size=1
        self._auth(self.superadmin)
        paged = self.client.get("/api/projects/?page_size=1")
        self.assertEqual(paged.status_code, status.HTTP_200_OK)
        self.assertEqual(len(paged.data["results"]), 1)
        self.assertEqual(paged.data["count"], 2)

    def test_income_batch_1c_document_header_and_atomic_rollback(self):
        mat_b = Material.objects.create(category=self.cat_beton, name="Beton M250", unit="kub")

        # 1. Read-only DIRECTOR cannot post batch document
        self._auth(self.director)
        forb = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "items": [{"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "10", "unit_price": "500000"}],
            },
            format="json",
        )
        self.assertEqual(forb.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Validation error (negative payment) rolls back atomically with 0 incomes created
        self._auth(self.operator)
        neg_pay = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "paid_amount_uzs": "-1000.00",
                "notes": "Manfiy to'lov testi",
                "items": [
                    {"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "5.00", "unit_price": "1000000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(neg_pay.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(MaterialIncome.objects.count(), 0)

        # 3. 1C batch document with 2 rows (10M + 20M = 30M) and header paid=15M -> waterfall split (10M + 5M)
        ok = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "paid_amount_uzs": "15000000.00",
                "notes": "1C Kirim #001",
                "items": [
                    {
                        "material": self.mat_beton.id,
                        "supplier": self.supplier.id,
                        "quantity": "10.00",
                        "unit_price": "1000000.00",
                        "invoice_number": "NK-101",
                    },
                    {
                        "material": mat_b.id,
                        "supplier": self.supplier.id,
                        "quantity": "20.00",
                        "unit_price": "1000000.00",
                        "invoice_number": "NK-102",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(ok.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ok.data["count"], 2)
        incomes = list(MaterialIncome.objects.order_by("id"))
        self.assertEqual(len(incomes), 2)
        self.assertEqual(incomes[0].paid_amount_uzs, Decimal("10000000.00"))
        self.assertEqual(incomes[1].paid_amount_uzs, Decimal("5000000.00"))
        self.assertEqual(incomes[0].payment_method, PaymentMethod.CASH)
        self.assertEqual(incomes[1].notes, "1C Kirim #001")
        self.assertEqual(SupplierPayment.objects.count(), 2)
        self.assertEqual(ProjectStock.objects.get(project=self.proj_a, material=mat_b).quantity_remaining, Decimal("20.00"))

        # 4. Ordering whitelist checks (?ordering=total_price_uzs / -total_price_uzs)
        asc = self.client.get("/api/warehouse/incomes/?ordering=total_price_uzs")
        self.assertEqual(asc.status_code, status.HTTP_200_OK)
        self.assertEqual(Decimal(asc.data["results"][0]["total_price_uzs"]), Decimal("10000000.00"))

        # 5. Atomic expense batch rolls back all rows when row 2 exceeds remaining stock
        bad_exp = self.client.post(
            "/api/warehouse/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "notes": "Atomic sarf roll back",
                "items": [
                    {"material": self.mat_beton.id, "quantity": "4.00", "block_or_floor": "1-qavat"},
                    {"material": mat_b.id, "quantity": "999.00", "block_or_floor": "2-qavat"},
                ],
            },
            format="json",
        )
        self.assertEqual(bad_exp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton).quantity_remaining, Decimal("10.00"))

        # 6. Valid expense, payroll, and revenue batches + ordering
        ok_exp = self.client.post(
            "/api/warehouse/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "items": [{"material": self.mat_beton.id, "quantity": "3.00", "block_or_floor": "1-blok"}],
            },
            format="json",
        )
        self.assertEqual(ok_exp.status_code, status.HTTP_201_CREATED)

        ok_pay = self.client.post(
            "/api/finance/payroll/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "payment_method": PaymentMethod.CASH,
                "items": [
                    {"worker_or_brigade_name": "Zafar", "accrued_amount_uzs": "5000000.00", "paid_amount_uzs": "3000000.00"},
                    {"worker_or_brigade_name": "Alisher", "accrued_amount_uzs": "8000000.00", "paid_amount_uzs": "8000000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(ok_pay.status_code, status.HTTP_201_CREATED)
        ordered_pay = self.client.get("/api/finance/payroll/?ordering=worker_or_brigade_name")
        self.assertEqual(ordered_pay.status_code, status.HTTP_200_OK)
        self.assertEqual(ordered_pay.data["results"][0]["worker_or_brigade_name"], "Alisher")
        self.assertEqual(ordered_pay.data["totals"]["active_count"], 2)
        self.assertEqual(Decimal(ordered_pay.data["totals"]["accrued_uzs"]), Decimal("13000000.00"))
        self.assertEqual(Decimal(ordered_pay.data["totals"]["paid_uzs"]), Decimal("11000000.00"))
        self.assertEqual(Decimal(ordered_pay.data["totals"]["debt_uzs"]), Decimal("2000000.00"))
        self.assertEqual(Decimal(ordered_pay.data["totals"]["cash_paid_uzs"]), Decimal("11000000.00"))
        filtered_bank = self.client.get("/api/finance/payroll/?payment_method=BANK_TRANSFER&date_from=2026-12-11&date_to=2026-12-11")
        self.assertEqual(filtered_bank.status_code, status.HTTP_200_OK)
        self.assertEqual(filtered_bank.data["totals"]["active_count"], 0)

        ok_rev = self.client.post(
            "/api/finance/revenues/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "items": [{"source_type": "APARTMENT_SALE", "payer_name": "Azizbek", "amount": "50000000.00"}],
            },
            format="json",
        )
        self.assertEqual(ok_rev.status_code, status.HTTP_201_CREATED)

    def test_material_specs_and_auto_tonna_kub_conversion(self):
        self._auth(self.superadmin)
        mat_res = self.client.post(
            "/api/warehouse/materials/",
            {
                "category": self.cat_beton.id,
                "name": "Sement M400 qop",
                "unit": "qop",
                "secondary_unit": "tonna",
                "secondary_per_unit": "0.050000",
                "specs": "M400, 50 kg qop",
                "min_stock_alert": "20.00",
            },
            format="json",
        )
        self.assertEqual(mat_res.status_code, status.HTTP_201_CREATED)
        mat_id = mat_res.data["id"]

        self._auth(self.operator)
        inc = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "items": [{"material": mat_id, "supplier": self.supplier.id, "quantity": "200.00", "unit_price": "45000.00"}],
            },
            format="json",
        )
        self.assertEqual(inc.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(inc.data["results"][0]["secondary_quantity"]), Decimal("10.00"))
        stk = ProjectStock.objects.get(project=self.proj_a, material_id=mat_id)
        self.assertEqual(stk.secondary_remaining, Decimal("10.00"))

        exp = self.client.post(
            "/api/warehouse/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "items": [{"material": mat_id, "quantity": "60.00", "block_or_floor": "2-qavat"}],
            },
            format="json",
        )
        self.assertEqual(exp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(exp.data["results"][0]["secondary_quantity"]), Decimal("3.00"))
        stk.refresh_from_db()
        self.assertEqual(stk.secondary_remaining, Decimal("7.00"))

    def test_bidirectional_input_unit_and_price_conversion_zero_drift(self):
        self._auth(self.superadmin)
        rebar = self.client.post(
            "/api/warehouse/materials/",
            {
                "category": self.cat_beton.id,
                "name": "Armatura d16 12m test",
                "unit": "tonna",
                "secondary_unit": "metr",
                "secondary_per_unit": "633.000000",
                "standard_length_m": "12.000",
                "specs": "D16 mm, 12m xlyst",
            },
            format="json",
        )
        self.assertEqual(rebar.status_code, status.HTTP_201_CREATED)
        rebar_id = rebar.data["id"]

        cement = self.client.post(
            "/api/warehouse/materials/",
            {
                "category": self.cat_beton.id,
                "name": "Sement qop test",
                "unit": "qop",
                "secondary_unit": "tonna",
                "secondary_per_unit": "0.050000",
            },
            format="json",
        )
        self.assertEqual(cement.status_code, status.HTTP_201_CREATED)
        cement_id = cement.data["id"]

        self._auth(self.operator)
        # 1. Buy Armatura by piece: 100 dona (12m) at 180,000 UZS/dona -> total MUST be 18,000,000 exact
        inc_rebar = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-12",
                "items": [
                    {
                        "material": rebar_id,
                        "supplier": self.supplier.id,
                        "input_unit": "dona (12m)",
                        "input_quantity": "100.00",
                        "input_unit_price": "180000.00",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(inc_rebar.status_code, status.HTTP_201_CREATED)
        row = inc_rebar.data["results"][0]
        self.assertEqual(row["input_unit"], "dona (12m)")
        self.assertEqual(Decimal(row["input_quantity"]), Decimal("100.00"))
        self.assertEqual(Decimal(row["secondary_quantity"]), Decimal("1200.00"))
        self.assertEqual(Decimal(row["quantity"]), Decimal("1.90"))
        self.assertEqual(Decimal(row["total_price_uzs"]), Decimal("18000000.00"))

        # 2. Buy Sement by tonna: 10 tonna at 900,000 UZS/tonna -> 200 qop at 45,000/qop
        inc_cem = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-12",
                "items": [
                    {
                        "material": cement_id,
                        "supplier": self.supplier.id,
                        "input_unit": "tonna",
                        "input_quantity": "10.00",
                        "input_unit_price": "900000.00",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(inc_cem.status_code, status.HTTP_201_CREATED)
        cem_row = inc_cem.data["results"][0]
        self.assertEqual(Decimal(cem_row["quantity"]), Decimal("200.00"))
        self.assertEqual(Decimal(cem_row["secondary_quantity"]), Decimal("10.00"))
        self.assertEqual(Decimal(cem_row["unit_price"]), Decimal("45000.00"))
        self.assertEqual(Decimal(cem_row["total_price_uzs"]), Decimal("9000000.00"))

        # 3. Spend Armatura by meters (633 m -> 1.00 tonna) & transfer by piece (10 dona (12m) -> 120 m, 0.19 t)
        exp = self.client.post(
            "/api/warehouse/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-12",
                "items": [{"material": rebar_id, "input_unit": "metr", "input_quantity": "633.00"}],
            },
            format="json",
        )
        self.assertEqual(exp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(exp.data["results"][0]["quantity"]), Decimal("1.00"))
        self.assertEqual(Decimal(exp.data["results"][0]["secondary_quantity"]), Decimal("633.00"))

        tr = self.client.post(
            "/api/warehouse/transfers/batch/",
            {
                "from_project": self.proj_a.id,
                "to_project": self.proj_b.id,
                "date": "2026-12-12",
                "items": [{"material": rebar_id, "input_unit": "dona (12m)", "input_quantity": "10.00"}],
            },
            format="json",
        )
        self.assertEqual(tr.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Decimal(tr.data["results"][0]["secondary_quantity"]), Decimal("120.00"))
        self.assertEqual(Decimal(tr.data["results"][0]["quantity"]), Decimal("0.19"))

        # 4. Unknown unit rejected at API boundary
        bad = self.client.post(
            "/api/warehouse/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-12",
                "items": [{"material": cement_id, "input_unit": "kub", "input_quantity": "5.00"}],
            },
            format="json",
        )
        self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)

        # 5. Material report export renders input_unit & input_unit_price cleanly
        rep = self.client.get(f"/api/reports/export/excel/?report=material&category={self.cat_beton.code}")
        self.assertEqual(rep.status_code, status.HTTP_200_OK)
        self.assertIn("spreadsheetml", rep["Content-Type"])

        # 6. Spending remaining base quantity resets secondary_remaining to 0.00 (no phantom residue)
        rem_rebar = ProjectStock.objects.get(project=self.proj_a, material_id=rebar_id)
        spend_all = self.client.post(
            "/api/warehouse/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-12",
                "items": [{"material": rebar_id, "quantity": str(rem_rebar.quantity_remaining)}],
            },
            format="json",
        )
        self.assertEqual(spend_all.status_code, status.HTTP_201_CREATED)
        rem_rebar.refresh_from_db()
        self.assertEqual(rem_rebar.quantity_remaining, Decimal("0.00"))
        self.assertEqual(rem_rebar.secondary_remaining, Decimal("0.00"))

    def test_overpayment_guards_for_linked_supplier_and_house_payments(self):
        self._auth(self.operator)
        # Linked supplier payment cannot exceed invoice total or target cancelled income
        inc = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "500000.00",
                "paid_amount_uzs": "3000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(inc.status_code, status.HTTP_201_CREATED)
        inc_id = inc.data["id"]

        over_sp = self.client.post(
            "/api/finance/supplier-payments/",
            {
                "project": self.proj_a.id,
                "supplier": self.supplier.id,
                "material_income": inc_id,
                "category": self.cat_beton.id,
                "amount": "2500000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(over_sp.status_code, status.HTTP_400_BAD_REQUEST)

        # House installment payment cannot exceed agreed price
        house = self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Test Owner",
                "house_address": "1-uy",
                "agreed_price": "100000000.00",
                "paid_amount_uzs": "80000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(house.status_code, status.HTTP_201_CREATED)
        over_hp = self.client.post(
            "/api/finance/house-purchase-payments/",
            {
                "house_purchase": house.data["id"],
                "amount": "30000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(over_hp.status_code, status.HTTP_400_BAD_REQUEST)


class WebSocketAuthTests(TransactionTestCase):
    def setUp(self):
        self.proj_a = ConstructionProject.objects.create(
            name="Chilonzor 12", code="CH-12", start_date=date(2026, 1, 1)
        )
        self.proj_b = ConstructionProject.objects.create(
            name="Yunusobod 16", code="YN-16", start_date=date(2026, 1, 1)
        )
        self.operator = User.objects.create_user("ws_op", password="password123", role=UserRole.OPERATOR)
        self.prorab = User.objects.create_user("ws_pm", password="password123", role=UserRole.PROJECT_MANAGER)
        self.prorab.assigned_projects.set([self.proj_a])

    def test_websocket_auth_and_operator_group_isolation(self):
        cache.clear()
        op_client = APIClient()
        op_client.force_authenticate(user=self.operator)
        op_ticket = op_client.post("/api/auth/ws-ticket/").data["ticket"]

        pm_client = APIClient()
        pm_client.force_authenticate(user=self.prorab)
        pm_ticket = pm_client.post("/api/auth/ws-ticket/").data["ticket"]

        raw_jwt = str(AccessToken.for_user(self.operator))

        async def _run():
            orig = [(b"origin", b"http://localhost")]
            # 0. Disallowed Origin rejected by AllowedHostsOriginValidator
            bad_origin = WebsocketCommunicator(
                asgi_app,
                f"/ws/dashboard/?ticket={op_ticket}",
                headers=[(b"origin", b"https://evil.example")],
            )
            connected, _ = await bad_origin.connect()
            self.assertFalse(connected)

            # 1. Anonymous rejected with 4001
            anon = WebsocketCommunicator(asgi_app, "/ws/dashboard/", headers=orig)
            connected, code = await anon.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4001)

            # 2. Raw JWT in ?token= is rejected (must use opaque ?ticket=)
            raw_comm = WebsocketCommunicator(asgi_app, f"/ws/dashboard/?token={raw_jwt}", headers=orig)
            connected, code = await raw_comm.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4001)

            # 3. Operator single-use ticket connects and joins private operator_<id> group
            op_comm = WebsocketCommunicator(asgi_app, f"/ws/dashboard/?ticket={op_ticket}", headers=orig)
            connected, _ = await op_comm.connect()
            self.assertTrue(connected)
            msg = await op_comm.receive_json_from()
            self.assertEqual(msg["groups"], [f"operator_{self.operator.id}"])
            await op_comm.disconnect()

            # 4. Reusing the same ticket is rejected (single-use)
            reuse_comm = WebsocketCommunicator(asgi_app, f"/ws/dashboard/?ticket={op_ticket}", headers=orig)
            connected, code = await reuse_comm.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4001)

            # 5. Prorab rejected from unassigned project with 4003
            pm_bad = WebsocketCommunicator(
                asgi_app, f"/ws/projects/{self.proj_b.id}/?ticket={pm_ticket}", headers=orig
            )
            connected, code = await pm_bad.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4003)

            # Close Channels worker-thread Postgres connection (CONN_MAX_AGE>0) so test DB drops cleanly
            await database_sync_to_async(connections.close_all)()

        asyncio.run(_run())


class FilterAndTotalsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user("flt_admin", password="password123", role=UserRole.SUPERADMIN)
        self.proj_a = ConstructionProject.objects.create(
            name="Obyekt A", code="FLT-A", start_date=date(2026, 1, 1)
        )
        self.proj_b = ConstructionProject.objects.create(
            name="Obyekt B", code="FLT-B", start_date=date(2026, 1, 1)
        )
        self.cat = MaterialCategory.objects.create(code="BETON", name="Beton", unit_label="kub", display_order=1)
        self.mat = Material.objects.create(category=self.cat, name="Beton M350", unit="kub")
        self.sup = Supplier.objects.create(name="Zavod")
        self.client.force_authenticate(user=self.admin)

    def test_transfer_project_filter_and_housing_totals_only_debt(self):
        # Income + transfer A -> B (matches ?project=A and ?project=B, not unconnected checks)
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat.id,
                "supplier": self.sup.id,
                "quantity": "10.00",
                "unit_price": "500000.00",
                "paid_amount_uzs": "0.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        tr = self.client.post(
            "/api/warehouse/transfers/",
            {
                "from_project": self.proj_a.id,
                "to_project": self.proj_b.id,
                "material": self.mat.id,
                "quantity": "3.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(tr.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.client.get("/api/warehouse/transfers/", {"project": self.proj_a.id}).data["count"], 1)
        self.assertEqual(self.client.get("/api/warehouse/transfers/", {"project": self.proj_b.id}).data["count"], 1)

        # Two houses: one fully paid, one with remaining debt
        self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Paid Owner",
                "house_address": "Uy-1",
                "agreed_price": "100000000.00",
                "paid_amount_uzs": "100000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Debt Owner",
                "house_address": "Uy-2",
                "agreed_price": "200000000.00",
                "paid_amount_uzs": "50000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        all_h = self.client.get("/api/finance/house-purchases/", {"is_cancelled": "false"})
        self.assertEqual(all_h.status_code, status.HTTP_200_OK)
        self.assertEqual(all_h.data["totals"]["active_count"], 2)
        self.assertEqual(all_h.data["totals"]["debt_uzs"], "150000000.00")

        debt_h = self.client.get("/api/finance/house-purchases/", {"only_debt": "true"})
        self.assertEqual(debt_h.status_code, status.HTTP_200_OK)
        self.assertEqual(debt_h.data["count"], 1)
        self.assertEqual(debt_h.data["results"][0]["owner_name"], "Debt Owner")
        self.assertEqual(debt_h.data["totals"]["debt_uzs"], "150000000.00")

        self.client.post(
            "/api/finance/apartment-allowances/",
            {
                "project": self.proj_a.id,
                "recipient_name": "Usta",
                "period_month": "2026-12",
                "amount": "3000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        al = self.client.get("/api/finance/apartment-allowances/", {"is_cancelled": "false"})
        self.assertEqual(al.status_code, status.HTTP_200_OK)
        self.assertEqual(al.data["totals"]["total_uzs"], "3000000.00")
        self.assertEqual(al.data["totals"]["cash_uzs"], "3000000.00")

    def test_opening_balances_debtors_director_cash_and_reset_order(self):
        # 1. Opening warehouse stock increases stock & avg unit price with ZERO cash spend and ZERO supplier debt
        op_stk = self.client.post(
            "/api/warehouse/opening-stocks/",
            {
                "project": self.proj_a.id,
                "material": self.mat.id,
                "quantity": "10.00",
                "unit_price_uzs": "800000.00",
                "date": "2026-12-12",
                "notes": "Daftardagi qoldiq",
            },
            format="json",
        )
        self.assertEqual(op_stk.status_code, status.HTTP_201_CREATED)
        stock = ProjectStock.objects.get(project=self.proj_a, material=self.mat)
        self.assertEqual(stock.quantity_remaining, Decimal("10.00"))
        self.assertEqual(stock.average_unit_price_uzs, Decimal("800000.00"))

        # 2. Opening cash in kassa via ProjectRevenue(OPENING_BALANCE)
        op_cash = self.client.post(
            "/api/finance/revenues/",
            {
                "project": self.proj_a.id,
                "source_type": "OPENING_BALANCE",
                "payer_name": "Boshlang'ich kassa",
                "amount": "50000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(op_cash.status_code, status.HTTP_201_CREATED)

        # 3. Opening supplier debt without stock + SupplierPayment reducing it cleanly
        op_sup = self.client.post(
            "/api/finance/opening-supplier-debts/",
            {
                "project": self.proj_a.id,
                "supplier": self.sup.id,
                "category": self.cat.id,
                "amount": "5000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(op_sup.status_code, status.HTTP_201_CREATED)

        # 4. Debtor & partial payment (overpayment blocked)
        deb = self.client.post(
            "/api/finance/debtors/",
            {
                "project": self.proj_a.id,
                "debtor_name": "Karimov Aziz",
                "reason": "Kvartira eski qarzi",
                "total_debt": "20000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(deb.status_code, status.HTTP_201_CREATED)
        over_dp = self.client.post(
            "/api/finance/debtor-payments/",
            {"debtor": deb.data["id"], "amount": "25000000.00", "payment_method": "CASH", "date": "2026-12-12"},
            format="json",
        )
        self.assertEqual(over_dp.status_code, status.HTTP_400_BAD_REQUEST)
        ok_dp = self.client.post(
            "/api/finance/debtor-payments/",
            {"debtor": deb.data["id"], "amount": "8000000.00", "payment_method": "CASH", "date": "2026-12-12"},
            format="json",
        )
        self.assertEqual(ok_dp.status_code, status.HTTP_201_CREATED)

        # 5. Director takes 15M from CASH and returns 5M to CASH -> 10M held; cash = 50M + 8M - 15M + 5M = 48M
        take = self.client.post(
            "/api/finance/director-cash/",
            {
                "project": self.proj_a.id,
                "director_name": "Dilshod Xolmatov",
                "direction": "TAKE",
                "amount": "15000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(take.status_code, status.HTTP_201_CREATED)
        ret = self.client.post(
            "/api/finance/director-cash/",
            {
                "project": self.proj_a.id,
                "director_name": "Dilshod Xolmatov",
                "direction": "RETURN",
                "amount": "5000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(ret.status_code, status.HTTP_201_CREATED)

        dash = self.client.get("/api/finance/dashboard/", {"project": self.proj_a.id})
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        st = dash.data["summary_totals"]
        self.assertEqual(st["materials_debt_uzs"], "5000000.00")
        self.assertEqual(st["debtors_remaining_uzs"], "12000000.00")
        self.assertEqual(st["director_held_uzs"], "10000000.00")
        cash_card = next(c for c in dash.data["cards"] if c["kind"] == "finance_cash")
        self.assertEqual(cash_card["balance_uzs"], "48000000.00")

        # Excel report export with new cards works without KeyError
        rep = self.client.get("/api/reports/export/excel/", {"report": "dashboard"})
        self.assertEqual(rep.status_code, status.HTTP_200_OK)
        rep_dc = self.client.get("/api/reports/export/excel/", {"report": "director_cash"})
        self.assertEqual(rep_dc.status_code, status.HTTP_200_OK)
        rep_deb = self.client.get("/api/reports/export/excel/", {"report": "debtors"})
        self.assertEqual(rep_deb.status_code, status.HTTP_200_OK)
        rep_pay_xlsx = self.client.get("/api/reports/export/excel/", {"report": "payroll"})
        self.assertEqual(rep_pay_xlsx.status_code, status.HTTP_200_OK)
        rep_pay_pdf = self.client.get("/api/reports/export/pdf/", {"report": "payroll"})
        self.assertEqual(rep_pay_pdf.status_code, status.HTTP_200_OK)

    def test_project_update_and_custom_expense_types(self):
        op = User.objects.create_user("flt_op", password="password123", role=UserRole.OPERATOR)
        self.client.force_authenticate(user=op)
        denied_proj = self.client.patch(f"/api/projects/{self.proj_a.id}/", {"name": "Hack"}, format="json")
        self.assertEqual(denied_proj.status_code, status.HTTP_403_FORBIDDEN)
        denied_et = self.client.post("/api/finance/expense-types/", {"code": "FUEL", "name": "Yoqilgi"}, format="json")
        self.assertEqual(denied_et.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.admin)
        upd = self.client.patch(
            f"/api/projects/{self.proj_a.id}/",
            {"name": "Chilonzor Yangi Nom", "floors_count": 16, "status": "PAUSED"},
            format="json",
        )
        self.assertEqual(upd.status_code, status.HTTP_200_OK)
        self.assertEqual(upd.data["name"], "Chilonzor Yangi Nom")
        self.assertEqual(upd.data["floors_count"], 16)

        et_res = self.client.post(
            "/api/finance/expense-types/",
            {"code": "yoqilgi", "name": "Yoqilg'i / Benzin", "display_order": 6},
            format="json",
        )
        self.assertEqual(et_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(et_res.data["code"], "YOQILGI")

        et_upd = self.client.patch(
            f"/api/finance/expense-types/{et_res.data['id']}/",
            {"name": "Dizel va Benzin"},
            format="json",
        )
        self.assertEqual(et_upd.status_code, status.HTTP_200_OK)

        exp_ok = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "YOQILGI",
                "title": "Ekskavator solyarka",
                "amount": "1500000.00",
                "currency": "UZS",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(exp_ok.status_code, status.HTTP_201_CREATED)
        self.assertEqual(exp_ok.data["category_display"], "Dizel va Benzin")

        exp_bad = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "NOT_EXISTS",
                "title": "Xato",
                "amount": "10000.00",
                "currency": "UZS",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(exp_bad.status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_full_crud_catalogs_and_documents(self):
        op = User.objects.create_user("crud_op", password="password123", role=UserRole.OPERATOR)

        # 1. Operator cannot PATCH/DELETE transactional documents or DELETE catalogs
        self.client.force_authenticate(user=op)
        inc_op = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat.id,
                "supplier": self.sup.id,
                "quantity": "10.00",
                "unit_price": "400000.00",
                "paid_amount_uzs": "1000000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(inc_op.status_code, status.HTTP_201_CREATED)
        inc_id = inc_op.data["id"]
        self.assertEqual(
            self.client.patch(f"/api/warehouse/incomes/{inc_id}/", {"notes": "x"}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.delete(f"/api/warehouse/incomes/{inc_id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.delete(f"/api/warehouse/suppliers/{self.sup.id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # 2. Admin can PATCH MaterialIncome & ProjectStock adjusts atomically without drift
        self.client.force_authenticate(user=self.admin)
        inc_upd = self.client.patch(
            f"/api/warehouse/incomes/{inc_id}/",
            {"quantity": "15.00", "unit_price": "400000.00", "paid_amount_uzs": "2500000.00", "notes": "Tahrirlandi"},
            format="json",
        )
        self.assertEqual(inc_upd.status_code, status.HTTP_200_OK)
        self.assertEqual(inc_upd.data["total_price_uzs"], "6000000.00")
        self.assertEqual(inc_upd.data["total_paid_uzs"], "2500000.00")
        stk = ProjectStock.objects.get(project=self.proj_a, material=self.mat)
        self.assertEqual(stk.quantity_remaining, Decimal("15.00"))

        # 3. Admin can PATCH Expense, Transfer, Payroll, Debtor & HousePurchase with guards
        exp = self.client.post(
            "/api/warehouse/expenses/",
            {"project": self.proj_a.id, "material": self.mat.id, "quantity": "5.00", "date": "2026-12-12"},
            format="json",
        )
        self.assertEqual(exp.status_code, status.HTTP_201_CREATED)
        exp_upd = self.client.patch(
            f"/api/warehouse/expenses/{exp.data['id']}/",
            {"quantity": "3.00", "block_or_floor": "B-2"},
            format="json",
        )
        self.assertEqual(exp_upd.status_code, status.HTTP_200_OK)
        stk.refresh_from_db()
        self.assertEqual(stk.quantity_remaining, Decimal("12.00"))

        # Admin DELETE on transactional doc soft-cancels safely and reverts stock
        exp_del = self.client.delete(f"/api/warehouse/expenses/{exp.data['id']}/")
        self.assertEqual(exp_del.status_code, status.HTTP_200_OK)
        stk.refresh_from_db()
        self.assertEqual(stk.quantity_remaining, Decimal("15.00"))

        # 4. Catalog Delete blocked while active docs exist, allowed for empty/unused catalog rows
        empty_proj = self.client.post(
            "/api/projects/",
            {"name": "Bo'sh Loyiha", "code": "EMP-1", "start_date": "2026-12-12"},
            format="json",
        ).data
        self.assertEqual(
            self.client.delete(f"/api/projects/{self.proj_a.id}/").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.delete(f"/api/projects/{empty_proj['id']}/").status_code,
            status.HTTP_204_NO_CONTENT,
        )

        # 5. User CRUD: Admin edits operator and cannot deactivate self
        op_upd = self.client.patch(
            f"/api/auth/users/{op.id}/",
            {"full_name": "Yangilangan Operator", "is_active": False},
            format="json",
        )
        self.assertEqual(op_upd.status_code, status.HTTP_200_OK)
        self.assertFalse(op_upd.data["is_active"])
        self.assertEqual(
            self.client.delete(f"/api/auth/users/{self.admin.id}/").status_code,
            status.HTTP_400_BAD_REQUEST,
        )

    def test_dashboard_with_today_expense_and_operator_material_create(self):
        from django.utils import timezone

        today_str = timezone.localdate().isoformat()
        self.client.force_authenticate(user=self.admin)
        exp_res = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "EXTRA",
                "title": "Bugungi texnika xarajati",
                "amount": "900000.00",
                "currency": "UZS",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.assertEqual(exp_res.status_code, status.HTTP_201_CREATED)

        dash = self.client.get("/api/finance/dashboard/")
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        self.assertEqual(dash.data["summary_totals"]["extra_expense_uzs"], "900000.00")
        self.assertEqual(dash.data["today_expense_uzs"], "900000.00")

        daily = self.client.get("/api/finance/daily-expenses/", {"date": today_str})
        self.assertEqual(daily.status_code, status.HTTP_200_OK)
        self.assertEqual(len(daily.data["items"]), 1)

        op = User.objects.create_user("mat_op", password="password123", role=UserRole.OPERATOR)
        self.client.force_authenticate(user=op)
        cat_id = self.mat.category_id
        mat_create = self.client.post(
            "/api/warehouse/materials/",
            {"category": cat_id, "name": "Tez qo'shilgan g'isht", "unit": "dona"},
            format="json",
        )
        self.assertEqual(mat_create.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            self.client.delete(f"/api/warehouse/materials/{mat_create.data['id']}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_material_calculator_standards_and_custom_density_formula(self):
        self.client.force_authenticate(user=self.admin)

        presets = self.client.get("/api/warehouse/materials/calculator-presets/")
        self.assertEqual(presets.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(presets.data["presets_count"], 20)

        seeded = self.client.post("/api/warehouse/materials/seed-standards/")
        self.assertEqual(seeded.status_code, status.HTTP_201_CREATED if seeded.status_code == 201 else status.HTTP_200_OK)
        self.assertGreaterEqual(seeded.data["created"], 20)
        # Idempotent second run creates 0 duplicates
        seeded_again = self.client.post("/api/warehouse/materials/seed-standards/")
        self.assertEqual(seeded_again.status_code, status.HTTP_200_OK)
        self.assertEqual(seeded_again.data["created"], 0)

        rebar = Material.objects.get(name="Armatura A500C d12 (11.7m)")
        fwd = self.client.post(
            "/api/warehouse/materials/calculate/",
            {"mode": "standard", "material_id": rebar.id, "input_unit": "metr", "quantity": "1000"},
            format="json",
        )
        self.assertEqual(fwd.status_code, status.HTTP_200_OK)
        self.assertEqual(fwd.data["weight_kg"], "889.00")
        self.assertEqual(fwd.data["weight_ton"], "0.8890")

        rev = self.client.post(
            "/api/warehouse/materials/calculate/",
            {"mode": "standard", "material_id": rebar.id, "input_unit": "tonna", "quantity": "0.889"},
            format="json",
        )
        self.assertEqual(rev.status_code, status.HTTP_200_OK)
        self.assertEqual(rev.data["length_m"], "1000.00")

        # Newly added GOST steel profiles (Ugolnik, Shveller, List) & construction aggregates
        ugolnik = Material.objects.get(name="Ugolnik 50x50x5 (6m)")
        ug_calc = self.client.post(
            "/api/warehouse/materials/calculate/",
            {"mode": "standard", "material_id": ugolnik.id, "input_unit": "dona (6m)", "quantity": "10"},
            format="json",
        )
        self.assertEqual(ug_calc.status_code, status.HTTP_200_OK)
        self.assertEqual(ug_calc.data["length_m"], "60.00")
        self.assertEqual(ug_calc.data["weight_kg"], "226.20")
        self.assertTrue(Material.objects.filter(name="Shveller 12P (12m)").exists())
        self.assertTrue(Material.objects.filter(name="Dvutavr 20B1 (12m)").exists())
        self.assertTrue(Material.objects.filter(name="List po'lat 4mm (1250x2500)").exists())
        self.assertTrue(Material.objects.filter(name="Daryo qumi (yuvilgan)").exists())

        # Plita meter totals on dashboard card, category summary, and income rows
        plita_60 = Material.objects.get(name="Plita PK 60-12-8 (6.0x1.2m)")
        plita_48 = Material.objects.get(name="Plita PK 48-12-8 (4.8x1.2m)")
        p1 = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": plita_60.id,
                "supplier": self.sup.id,
                "quantity": "10.00",
                "size_spec": "600x120",
                "unit_price": "1800000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "10000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(p1.status_code, status.HTTP_201_CREATED)
        p2 = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": plita_48.id,
                "supplier": self.sup.id,
                "quantity": "5.00",
                "size_spec": "480x120",
                "unit_price": "1500000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "5000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(p2.status_code, status.HTTP_201_CREATED)
        pe = self.client.post(
            "/api/warehouse/expenses/",
            {
                "project": self.proj_a.id,
                "material": plita_60.id,
                "quantity": "2.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(pe.status_code, status.HTTP_201_CREATED)
        dash_plita = next(c for c in self.client.get("/api/finance/dashboard/").data["cards"] if c["code"] == "PLITA")
        self.assertEqual(dash_plita["total_meters"], "84.00")
        self.assertEqual(dash_plita["used_meters"], "12.00")
        self.assertEqual(dash_plita["remaining_meters"], "72.00")
        cat_sum = self.client.get("/api/finance/category-summary/PLITA/").data
        self.assertEqual(cat_sum["brought_meters"], "84.00")
        self.assertEqual(cat_sum["remaining_meters"], "72.00")
        self.assertEqual(p1.data["total_meters"], "60.00")

        # Plita income entered directly in metr (48m of PK 48-12 -> 10 dona, 16.50 tonna, 24M UZS)
        p_m = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": plita_48.id,
                "supplier": self.sup.id,
                "input_unit": "metr",
                "input_quantity": "48.00",
                "input_unit_price": "500000.00",
                "size_spec": "480x120",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "10000000.00",
                "payment_method": "CASH",
                "date": "2026-12-12",
            },
            format="json",
        )
        self.assertEqual(p_m.status_code, status.HTTP_201_CREATED)
        self.assertEqual(p_m.data["quantity"], "10.00")
        self.assertEqual(p_m.data["secondary_quantity"], "16.50")
        self.assertEqual(p_m.data["total_price_uzs"], "24000000.00")
        self.assertEqual(p_m.data["total_meters"], "48.00")

        # Custom sheet: 2500x1250x4 mm, steel 7850 kg/m3, 10 sheets -> 981.25 kg
        custom_box = self.client.post(
            "/api/warehouse/materials/calculate/",
            {
                "mode": "custom",
                "shape": "box",
                "length_mm": "2500",
                "width_mm": "1250",
                "thickness_mm": "4",
                "density_kg_m3": "7850",
                "count": "10",
            },
            format="json",
        )
        self.assertEqual(custom_box.status_code, status.HTTP_200_OK)
        self.assertEqual(custom_box.data["total_volume_m3"], "0.1250")
        self.assertEqual(custom_box.data["total_weight_kg"], "981.25")
        self.assertEqual(custom_box.data["total_weight_ton"], "0.9813")

    def test_observer_role_read_only_across_projects(self):
        self.client.force_authenticate(user=self.admin)
        created = self.client.post(
            "/api/auth/users/",
            {
                "username": "kuzatuvchi_1",
                "full_name": "Kuzatuvchi Test",
                "role": UserRole.OBSERVER,
                "password": "ObserverPass123!",
            },
            format="json",
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)
        self.assertEqual(created.data["role"], UserRole.OBSERVER)

        obs = User.objects.get(username="kuzatuvchi_1")
        self.client.force_authenticate(user=obs)

        # Read-only endpoints succeed across all projects
        self.assertEqual(self.client.get("/api/finance/dashboard/").status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get("/api/projects/").status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get("/api/warehouse/materials/").status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get("/api/reports/export/excel/", {"report": "dashboard"}).status_code, status.HTTP_200_OK)

        # Any write/create/cancel/settings mutation is forbidden (403)
        self.assertEqual(
            self.client.post(
                "/api/finance/expenses/",
                {
                    "project": self.proj_a.id,
                    "category": "EXTRA",
                    "title": "Hack",
                    "amount": "1000.00",
                    "currency": "UZS",
                    "payment_method": "CASH",
                    "date": "2026-12-12",
                },
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(
                "/api/warehouse/materials/",
                {"category": self.mat.category_id, "name": "Test", "unit": "dona"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(
                "/api/warehouse/suppliers/",
                {"name": "Hack Sup"},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.patch("/api/auth/settings/", {"company_name": "Hack"}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_brigade_catalog_payroll_filter_and_dashboard_cards(self):
        op = User.objects.create_user("br_op", password="password123", role=UserRole.OPERATOR)
        self.client.force_authenticate(user=op)

        # Operator creates 2 project-scoped brigades directly from catalog endpoint
        b1 = self.client.post(
            "/api/finance/brigades/",
            {"project": self.proj_a.id, "name": "Usta Baxtiyor brigadasi", "specialty": "G'isht terish"},
            format="json",
        )
        self.assertEqual(b1.status_code, status.HTTP_201_CREATED)
        b2 = self.client.post(
            "/api/finance/brigades/",
            {"project": self.proj_a.id, "name": "Monolit Jamoasi", "specialty": "Beton / Armatura"},
            format="json",
        )
        self.assertEqual(b2.status_code, status.HTTP_201_CREATED)

        # Operator records batch payroll linking brigade IDs (worker_or_brigade_name auto-filled)
        batch = self.client.post(
            "/api/finance/payroll/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-12",
                "payment_method": "CASH",
                "items": [
                    {
                        "brigade": b1.data["id"],
                        "work_description": "1-qavat g'isht",
                        "accrued_amount_uzs": "10000000.00",
                        "paid_amount_uzs": "4000000.00",
                    },
                    {
                        "brigade": b2.data["id"],
                        "work_description": "Rigel beton",
                        "accrued_amount_uzs": "8000000.00",
                        "paid_amount_uzs": "8000000.00",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(batch.status_code, status.HTTP_201_CREATED)

        # Dashboard returns brigade_cards with per-brigade totals
        self.client.force_authenticate(user=self.admin)
        dash = self.client.get("/api/finance/dashboard/", {"project": self.proj_a.id})
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        cards = dash.data["brigade_cards"]
        c1 = next(c for c in cards if c["brigade_id"] == b1.data["id"])
        c2 = next(c for c in cards if c["brigade_id"] == b2.data["id"])
        self.assertEqual(c1["name"], "Usta Baxtiyor brigadasi")
        self.assertEqual(c1["accrued_uzs"], "10000000.00")
        self.assertEqual(c1["paid_uzs"], "4000000.00")
        self.assertEqual(c1["debt_uzs"], "6000000.00")
        self.assertEqual(c2["debt_uzs"], "0.00")

        # Filtering /api/finance/payroll/?project=...&brigade=<id> isolates that brigade while keeping project's cards
        filtered = self.client.get(
            "/api/finance/payroll/", {"project": self.proj_a.id, "brigade": b1.data["id"]}
        )
        self.assertEqual(filtered.status_code, status.HTTP_200_OK)
        self.assertEqual(filtered.data["count"], 1)
        self.assertEqual(filtered.data["totals"]["debt_uzs"], "6000000.00")
        self.assertEqual(len(filtered.data["by_brigade"]), 2)

        # Linked brigade cannot be deleted while active payroll exists
        self.assertEqual(
            self.client.delete(f"/api/finance/brigades/{b1.data['id']}/").status_code,
            status.HTTP_400_BAD_REQUEST,
        )


class AccountingAndOneCFeaturesAPITest(TestCase):
    """Covers 1C DocumentGroup Draft/Post/Unpost, doc numbering, period lock, operator edit, returns/audits, 1C reports, global search."""

    def setUp(self):
        self.proj_a = ConstructionProject.objects.create(
            name="Chilonzor 12", code="CH-12", start_date=date(2026, 1, 1), budget_limit=Decimal("1000000000.00")
        )
        self.superadmin = User.objects.create_user("sa_1c", password="password123", role=UserRole.SUPERADMIN, full_name="Super")
        self.operator = User.objects.create_user("op_1c", password="password123", role=UserRole.OPERATOR, full_name="Oper")
        self.cat_beton = MaterialCategory.objects.create(code="BETON", name="Beton", unit_label="kub", display_order=1)
        self.cat_arm = MaterialCategory.objects.create(code="ARMATURA", name="Armatura", unit_label="tonna", display_order=2)
        self.mat_beton = Material.objects.create(
            category=self.cat_beton, name="Beton M350", unit="kub", min_stock_alert=Decimal("10.00")
        )
        self.mat_armatura = Material.objects.create(category=self.cat_arm, name="Armatura 12mm", unit="tonna")
        self.supplier = Supplier.objects.create(name="Beton Zavod")
        self.client = APIClient()

    def _auth(self, user):
        self.client.force_authenticate(user=user)

    def tearDown(self):
        cache.clear()

    def test_document_group_draft_post_unpost_and_auto_numbering(self):
        self._auth(self.operator)
        today_str = timezone.localdate().isoformat()
        year = timezone.localdate().year

        # 1. Create DRAFT multi-row income document (must NOT change stock)
        draft_res = self.client.post(
            "/api/warehouse/documents/",
            {
                "doc_type": "INCOME",
                "date": today_str,
                "header_payload": {
                    "project": self.proj_a.id,
                    "currency": "UZS",
                    "exchange_rate": "1.00",
                    "payment_method": "BANK_TRANSFER",
                    "paid_amount_uzs": "1000000.00",
                    "notes": "Qoralama yuk",
                },
                "rows_payload": [
                    {
                        "material": self.mat_beton.id,
                        "supplier": self.supplier.id,
                        "quantity": "10.00",
                        "unit_price": "500000.00",
                        "invoice_number": "SF-1",
                    },
                    {
                        "material": self.mat_armatura.id,
                        "supplier": self.supplier.id,
                        "quantity": "2.00",
                        "unit_price": "8000000.00",
                        "invoice_number": "SF-2",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(draft_res.status_code, status.HTTP_201_CREATED)
        doc_id = draft_res.data["id"]
        self.assertEqual(draft_res.data["status"], "DRAFT")
        self.assertTrue(draft_res.data["doc_number"].startswith(f"KR-{year}-"))
        self.assertEqual(ProjectStock.objects.filter(project=self.proj_a).count(), 0)

        # 2. Post DRAFT -> POSTED (updates stock & creates linked income rows)
        post_res = self.client.post(f"/api/warehouse/documents/{doc_id}/post/", {}, format="json")
        self.assertEqual(post_res.status_code, status.HTTP_200_OK)
        self.assertEqual(post_res.data["status"], "POSTED")
        stock_b = ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton)
        self.assertEqual(stock_b.quantity_remaining, Decimal("10.00"))
        self.assertEqual(MaterialIncome.objects.filter(doc_group_id=doc_id, is_cancelled=False).count(), 2)

        # 3. Unpost -> back to DRAFT when operator edit enabled (admin unpost always allowed)
        self._auth(self.superadmin)
        unpost_res = self.client.post(
            f"/api/warehouse/documents/{doc_id}/unpost/", {"reason": "Qayta tekshirish"}, format="json"
        )
        self.assertEqual(unpost_res.status_code, status.HTTP_200_OK)
        self.assertEqual(unpost_res.data["status"], "DRAFT")
        stock_b.refresh_from_db()
        self.assertEqual(stock_b.quantity_remaining, Decimal("0.00"))

        # 4. Re-post works cleanly
        repost_res = self.client.post(f"/api/warehouse/documents/{doc_id}/post/", {}, format="json")
        self.assertEqual(repost_res.status_code, status.HTTP_200_OK)
        stock_b.refresh_from_db()
        self.assertEqual(stock_b.quantity_remaining, Decimal("10.00"))

        # 5. Batch creation on income as operator also creates sequential POSTED DocumentGroup (#1 + #12)
        self._auth(self.operator)
        b_res = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": today_str,
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "paid_amount_uzs": "0.00",
                "items": [
                    {
                        "material": self.mat_beton.id,
                        "supplier": self.supplier.id,
                        "quantity": "5.00",
                        "unit_price": "500000.00",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(b_res.status_code, status.HTTP_201_CREATED)
        self.assertNotEqual(b_res.data["doc_number"], draft_res.data["doc_number"])
        self.assertTrue(b_res.data["doc_number"].startswith(f"KR-{year}-"))

        # 6. Operator opens posted batch document b_doc_id and appends row via sync(extra_rows) -> SAME doc_number!
        self._auth(self.operator)
        b_doc_id = b_res.data["doc_group"]
        app_res = self.client.post(
            f"/api/warehouse/documents/{b_doc_id}/sync/",
            {
                "extra_rows": [
                    {
                        "material": self.mat_armatura.id,
                        "supplier": self.supplier.id,
                        "quantity": "3.00",
                        "unit_price": "8000000.00",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(app_res.status_code, status.HTTP_200_OK)
        self.assertEqual(app_res.data["doc_number"], b_res.data["doc_number"])
        self.assertEqual(app_res.data["rows_count"], 2)
        self.assertEqual(MaterialIncome.objects.filter(doc_group_id=b_doc_id, is_cancelled=False).count(), 2)

        # 7. Superadmin edits existing row + adds row inside posted doc_id -> SAME doc_number, updated stock!
        self._auth(self.superadmin)
        rep_res = self.client.post(
            f"/api/warehouse/documents/{doc_id}/sync/",
            {
                "date": today_str,
                "header_payload": {"project": self.proj_a.id, "paid_amount_uzs": "1000000.00", "payment_method": "BANK_TRANSFER"},
                "rows_payload": [
                    {"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "12.00", "unit_price": "500000.00"},
                    {"material": self.mat_armatura.id, "supplier": self.supplier.id, "quantity": "2.00", "unit_price": "8000000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(rep_res.status_code, status.HTTP_200_OK)
        self.assertEqual(rep_res.data["doc_number"], draft_res.data["doc_number"])
        self.assertEqual(rep_res.data["rows_count"], 2)
        stock_b.refresh_from_db()
        self.assertEqual(stock_b.quantity_remaining, Decimal("17.00"))

        # 8. Single POST /warehouse/incomes/ also receives a DocumentGroup automatically
        single_res = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "1.00",
                "unit_price": "500000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "0.00",
                "payment_method": "CASH",
                "date": today_str,
            },
            format="json",
        )
        self.assertEqual(single_res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(single_res.data["doc_group"])
        self.assertTrue(single_res.data["doc_number"].startswith(f"KR-{year}-"))

    def test_period_lock_and_operator_edit_permission(self):
        from apps.users.models import SystemSettings

        # Seed a transaction dated 2026-10-10
        self._auth(self.operator)
        inc = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "4.00",
                "unit_price": "500000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "0.00",
                "payment_method": "CASH",
                "date": "2026-10-10",
            },
            format="json",
        )
        self.assertEqual(inc.status_code, status.HTTP_201_CREATED)
        inc_id = inc.data["id"]

        # Operator cannot edit by default
        blocked_edit = self.client.patch(
            f"/api/warehouse/incomes/{inc_id}/", {"notes": "Op edit"}, format="json"
        )
        self.assertEqual(blocked_edit.status_code, status.HTTP_403_FORBIDDEN)

        # Superadmin enables allow_operator_edit=True
        sys_s = SystemSettings.get_solo()
        sys_s.allow_operator_edit = True
        sys_s.save(update_fields=["allow_operator_edit"])

        ok_edit = self.client.patch(
            f"/api/warehouse/incomes/{inc_id}/", {"notes": "Op edit allowed"}, format="json"
        )
        self.assertEqual(ok_edit.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_edit.data["notes"], "Op edit allowed")

        # Set period_lock_date to 2026-10-15 -> mutations <= 2026-10-15 blocked for everyone
        sys_s.period_lock_date = date(2026, 10, 15)
        sys_s.save(update_fields=["period_lock_date"])

        locked_create = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "1.00",
                "unit_price": "500000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "0.00",
                "payment_method": "CASH",
                "date": "2026-10-15",
            },
            format="json",
        )
        self.assertEqual(locked_create.status_code, status.HTTP_400_BAD_REQUEST)

        self._auth(self.superadmin)
        locked_patch = self.client.patch(
            f"/api/warehouse/incomes/{inc_id}/", {"notes": "Closed period"}, format="json"
        )
        self.assertEqual(locked_patch.status_code, status.HTTP_400_BAD_REQUEST)
        locked_cancel = self.client.post(
            f"/api/warehouse/incomes/{inc_id}/cancel/", {"cancel_reason": "Old period"}, format="json"
        )
        self.assertEqual(locked_cancel.status_code, status.HTTP_400_BAD_REQUEST)

    def test_material_return_inventory_audit_reports_and_global_search(self):
        self._auth(self.superadmin)
        d1 = "2026-11-01"
        d2 = "2026-11-10"

        # Receive 20 m3 Beton @ 500,000 = 10,000,000
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "20.00",
                "unit_price": "500000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "paid_amount_uzs": "4000000.00",
                "payment_method": "CASH",
                "date": d1,
                "invoice_number": "INV-9988",
            },
            format="json",
        )

        # Partial return 5 m3 to supplier reducing debt (2,500,000) -> stock 15, debt 3,500,000
        ret = self.client.post(
            "/api/warehouse/returns/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "5.00",
                "unit_price_uzs": "500000.00",
                "refund_method": "DEBT_REDUCTION",
                "date": d2,
                "notes": "Ortiqcha beton qaytdi",
            },
            format="json",
        )
        self.assertEqual(ret.status_code, status.HTTP_201_CREATED)
        stock = ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton)
        self.assertEqual(stock.quantity_remaining, Decimal("15.00"))

        dash = self.client.get("/api/finance/dashboard/", {"project": self.proj_a.id})
        self.assertEqual(dash.data["summary_totals"]["materials_debt_uzs"], "3500000.00")

        # Inventory audit adjusts physical count 15 -> 14 (-1 short)
        aud = self.client.post(
            "/api/warehouse/audits/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "actual_quantity": "14.00",
                "date": d2,
                "notes": "Oylik inventarizatsiya",
            },
            format="json",
        )
        self.assertEqual(aud.status_code, status.HTTP_201_CREATED)
        self.assertEqual(aud.data["difference_quantity"], "-1.00")
        stock.refresh_from_db()
        self.assertEqual(stock.quantity_remaining, Decimal("14.00"))

        # Accounting JSON reports (osv, akt_sverki, kassa_kitobi) + Excel export
        for rep in ("osv", "akt_sverki", "kassa_kitobi"):
            r = self.client.get("/api/reports/accounting/", {"report": rep, "project": self.proj_a.id})
            self.assertEqual(r.status_code, status.HTTP_200_OK)
            self.assertGreaterEqual(len(r.data["rows"]), 1)
            ex = self.client.get("/api/reports/export/excel/", {"report": rep, "project": self.proj_a.id})
            self.assertEqual(ex.status_code, status.HTTP_200_OK)

        # Global search finds INV-9988 & supplier
        gs = self.client.get("/api/finance/global-search/", {"q": "INV-9988"})
        self.assertEqual(gs.status_code, status.HTTP_200_OK)
        self.assertTrue(any(item["kind"] == "income" for item in gs.data["results"]))

    def test_housing_batch_document_group_search_and_merge_migration(self):
        self._auth(self.superadmin)
        res = self.client.post(
            "/api/finance/apartment-allowances/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-13",
                "items": [
                    {
                        "project": self.proj_a.id,
                        "recipient_name": "Karimov Dilshod",
                        "period_month": "2026-12",
                        "amount": "2000000.00",
                        "currency": "UZS",
                        "exchange_rate": "1.00",
                        "payment_method": "CASH",
                        "date": "2026-12-13",
                    },
                    {
                        "project": self.proj_a.id,
                        "recipient_name": "Xolmatov Aziz",
                        "period_month": "2026-12",
                        "amount": "1500000.00",
                        "currency": "UZS",
                        "exchange_rate": "1.00",
                        "payment_method": "CASH",
                        "date": "2026-12-13",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(res.data["count"], 2)
        self.assertTrue(res.data["doc_number"].startswith("KP-2026-"))

        search_res = self.client.get(
            "/api/warehouse/documents/", {"doc_type": "ALLOWANCE", "search": "Karimov"}
        )
        self.assertEqual(search_res.status_code, status.HTTP_200_OK)
        self.assertEqual(search_res.data["count"], 1)
        self.assertEqual(search_res.data["results"][0]["rows_count"], 2)
        self.assertEqual(search_res.data["results"][0]["total_sum_uzs"], "3500000.00")

        # Simulate split legacy backfill groups created within 2 seconds and verify merge migration combines them
        import importlib
        from django.apps import apps
        from apps.finance.models import ProjectExpense
        from apps.warehouse.models import DocumentGroup

        g1 = DocumentGroup.objects.create(
            doc_type="EXTRA",
            doc_number="XR-2026-9001",
            status="POSTED",
            project=self.proj_a,
            date="2026-12-12",
            header_payload={"currency": "UZS", "payment_method": "CASH"},
            rows_payload=[],
            created_by=self.superadmin,
        )
        g2 = DocumentGroup.objects.create(
            doc_type="EXTRA",
            doc_number="XR-2026-9002",
            status="POSTED",
            project=self.proj_a,
            date="2026-12-12",
            header_payload={"currency": "UZS", "payment_method": "CASH"},
            rows_payload=[],
            created_by=self.superadmin,
        )
        ProjectExpense.objects.create(
            doc_group=g1,
            project=self.proj_a,
            category="FOOD",
            title="Non",
            amount=Decimal("20000.00"),
            date="2026-12-12",
            created_by=self.superadmin,
        )
        ProjectExpense.objects.create(
            doc_group=g2,
            project=self.proj_a,
            category="FOOD",
            title="Sabzi",
            amount=Decimal("30000.00"),
            date="2026-12-12",
            created_by=self.superadmin,
        )
        mig = importlib.import_module("apps.warehouse.migrations.0008_merge_backfill_and_backfill_housing")
        mig._merge_and_backfill(apps, None)
        self.assertTrue(DocumentGroup.objects.filter(pk=g1.pk).exists())
        self.assertFalse(DocumentGroup.objects.filter(pk=g2.pk).exists())
        self.assertEqual(ProjectExpense.objects.filter(doc_group=g1).count(), 2)

    def test_period_reports_and_daily_expenses_range(self):
        self._auth(self.superadmin)
        from apps.finance.models import ProjectExpense

        ProjectExpense.objects.create(
            project=self.proj_a,
            category="FOOD",
            title="Haftalik non",
            amount=Decimal("100000.00"),
            date="2026-12-08",
            created_by=self.superadmin,
        )
        ProjectExpense.objects.create(
            project=self.proj_a,
            category="FOOD",
            title="Oylik suv",
            amount=Decimal("250000.00"),
            date="2026-12-13",
            created_by=self.superadmin,
        )

        wk_res = self.client.get(
            "/api/finance/daily-expenses/",
            {"date_from": "2026-12-07", "date_to": "2026-12-13", "project": self.proj_a.id},
        )
        self.assertEqual(wk_res.status_code, status.HTTP_200_OK)
        self.assertEqual(wk_res.data["totals"]["total_uzs"], "350000.00")

        for fmt in ("excel", "pdf"):
            r_daily = self.client.get(
                f"/api/reports/export/{fmt}/",
                {"report": "daily", "date_from": "2026-12-01", "date_to": "2026-12-31", "project": self.proj_a.id},
            )
            self.assertEqual(r_daily.status_code, status.HTTP_200_OK)
            r_dash = self.client.get(
                f"/api/reports/export/{fmt}/",
                {"report": "dashboard", "date_from": "2026-01-01", "date_to": "2026-12-31", "project": self.proj_a.id},
            )
            self.assertEqual(r_dash.status_code, status.HTTP_200_OK)

    def test_document_group_and_report_query_optimization(self):
        self._auth(self.superadmin)
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        from apps.reports.accounting_reports import build_osv_report

        mat2 = Material.objects.create(category=self.mat_beton.category, name="Beton M250", unit="kub")
        batch_res = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-10",
                "currency": "UZS",
                "payment_method": "CASH",
                "items": [
                    {
                        "material": self.mat_beton.id,
                        "supplier": self.supplier.id,
                        "quantity": "5.00",
                        "unit_price": "500000.00",
                    },
                    {
                        "material": mat2.id,
                        "supplier": self.supplier.id,
                        "quantity": "4.00",
                        "unit_price": "450000.00",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(batch_res.status_code, status.HTTP_201_CREATED)
        group_id = batch_res.data["doc_group"]

        # List with ?doc_type=INCOME should only prefetch INCOME child relations (no 11-way prefetch fan-out)
        with CaptureQueriesContext(connection) as list_ctx:
            list_res = self.client.get("/api/warehouse/documents/?doc_type=INCOME")
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        self.assertLessEqual(len(list_ctx), 5)

        # Retrieve with multiple child rows should annotate linked_paid_uzs & select_related (no per-row N+1)
        with CaptureQueriesContext(connection) as det_ctx:
            det_res = self.client.get(f"/api/warehouse/documents/{group_id}/")
        self.assertEqual(det_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(det_res.data["children"]), 2)
        self.assertLessEqual(len(det_ctx), 5)

        # Future-dated record excluded by SQL date_to filter in OSV report
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": mat2.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "400000.00",
                "date": "2026-12-25",
            },
            format="json",
        )
        _, _, _, osv_rows, _, _ = build_osv_report([self.proj_a.id], None, date(2026, 12, 1), date(2026, 12, 15))
        m250_row = next((r for r in osv_rows if r[2] == "Beton M250"), None)
        self.assertIsNotNone(m250_row)
        self.assertEqual(m250_row[6], Decimal("4.00"))

    def test_security_reconciliation_plita_and_cyrillic_pdf_fixes(self):
        from apps.finance.services import get_dashboard_summary
        from apps.warehouse.calculator import extract_plita_length_m
        from apps.warehouse.document_service import sync_document_group
        from apps.warehouse.models import DocumentGroup, MaterialCategory, MaterialReturn, ReturnRefundMethod

        # 1. extract_plita_length_m handles short PK series (PK 18-12 -> 1.8m) and width-first mm (800x6000 -> 6.0m)
        self.assertEqual(extract_plita_length_m("PK 18-12", None, ""), Decimal("1.800"))
        self.assertEqual(extract_plita_length_m("800x6000", None, ""), Decimal("6.000"))
        self.assertEqual(extract_plita_length_m("600x120", None, ""), Decimal("6.000"))
        self.assertEqual(extract_plita_length_m("", Decimal("4.800"), "Plita PK 48-12-8"), Decimal("4.800"))

        # 2. Operator isolation and project consistency in sync_document_group(extra_rows)
        self._auth(self.operator)
        res = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-11",
                "currency": "UZS",
                "payment_method": "CASH",
                "items": [
                    {
                        "material": self.mat_beton.id,
                        "supplier": self.supplier.id,
                        "quantity": "5.00",
                        "unit_price": "400000.00",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        grp = DocumentGroup.objects.get(pk=res.data["doc_group"])
        other_op = User.objects.create_user("op_sec", password="password123", role=UserRole.OPERATOR)
        with self.assertRaises(Exception):
            sync_document_group(
                grp,
                extra_rows=[{"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "1", "unit_price": "100"}],
                user=other_op,
            )
        # Attempted project override inside header_payload must still bind child row to group.project (proj_a)
        proj_other = ConstructionProject.objects.create(name="Boshqa", code="OTH-1", start_date=date(2026, 1, 1))
        sync_document_group(
            grp,
            header_data={"project": proj_other.id},
            extra_rows=[{"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "1.00", "unit_price": "400000.00"}],
            user=self.operator,
        )
        self.assertEqual(grp.incomes.filter(project=proj_other).count(), 0)
        self.assertEqual(grp.incomes.filter(project=self.proj_a).count(), 2)

        # 3. Cancelled DocumentGroup retrieve() still returns its cancelled child rows matching rows_count
        self._auth(self.superadmin)
        self.client.post(f"/api/warehouse/documents/{grp.id}/cancel/", {"cancel_reason": "Tekshiruv"}, format="json")
        det_cancelled = self.client.get(f"/api/warehouse/documents/{grp.id}/")
        self.assertEqual(det_cancelled.status_code, status.HTTP_200_OK)
        self.assertEqual(len(det_cancelled.data["children"]), 2)

        # 4. Dashboard summary_totals vs project_comparison debt parity after DEBT_REDUCTION return
        cat_plita, _ = MaterialCategory.objects.get_or_create(code="PLITA", defaults={"name": "Plita"})
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "500000.00",
                "date": "2026-12-12",
            },
            format="json",
        )
        MaterialReturn.objects.create(
            project=self.proj_a,
            material=self.mat_beton,
            supplier=self.supplier,
            quantity=Decimal("2.00"),
            unit_price_uzs=Decimal("500000.00"),
            refund_method=ReturnRefundMethod.DEBT_REDUCTION,
            date="2026-12-12",
            created_by=self.superadmin,
        )
        dash = get_dashboard_summary(self.superadmin)
        comp_debt_sum = sum(Decimal(p["total_debt_uzs"]) for p in dash["project_comparison"])
        self.assertEqual(comp_debt_sum, Decimal(dash["summary_totals"]["total_debt_uzs"]))

        # 5. PdfExportView handles Cyrillic Uzbek characters cleanly
        from apps.finance.models import ProjectExpense

        ProjectExpense.objects.create(
            project=self.proj_a,
            category="FOOD",
            title="Қурилиш Ўзбек Ғишт Ҳисоби",
            amount=Decimal("50000.00"),
            date="2026-12-13",
            created_by=self.superadmin,
        )
        pdf_res = self.client.get("/api/reports/export/pdf/?report=daily&date=2026-12-13")
        self.assertEqual(pdf_res.status_code, status.HTTP_200_OK)
        self.assertEqual(pdf_res["Content-Type"], "application/pdf")

    def test_payroll_multirole_brigades_and_all_materials_opening_stock_and_split_routes(self):
        from apps.finance.models import Brigade, WorkerPayroll
        from apps.warehouse.models import OpeningStock, ProjectStock

        # 1. Payroll 2-row draft post + 3rd row sync must preserve per-row brigade IDs (not wipe via header defaults)
        self._auth(self.superadmin)
        b1 = Brigade.objects.create(project=self.proj_a, name="Suvoqchilar 1", specialty="Suvoq")
        b2 = Brigade.objects.create(project=self.proj_a, name="G'ishtchi 2", specialty="Terish")
        b3 = Brigade.objects.create(project=self.proj_a, name="Kafelchi 3", specialty="Kafel")

        draft_res = self.client.post(
            "/api/warehouse/documents/",
            {
                "doc_type": "PAYROLL",
                "project": self.proj_a.id,
                "date": "2026-12-13",
                "status": "DRAFT",
                "header_payload": {"project": self.proj_a.id, "date": "2026-12-13", "payment_method": "CASH"},
                "rows_payload": [
                    {
                        "brigade": b1.id,
                        "worker_or_brigade_name": b1.name,
                        "work_description": "1-qavat suvoq",
                        "accrued_amount_uzs": "1000000.00",
                        "paid_amount_uzs": "500000.00",
                    },
                    {
                        "brigade": b2.id,
                        "worker_or_brigade_name": b2.name,
                        "work_description": "2-qavat g'isht",
                        "accrued_amount_uzs": "2000000.00",
                        "paid_amount_uzs": "1000000.00",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(draft_res.status_code, status.HTTP_201_CREATED)
        pr_grp_id = draft_res.data["id"]

        post_res = self.client.post(f"/api/warehouse/documents/{pr_grp_id}/post/", {}, format="json")
        self.assertEqual(post_res.status_code, status.HTTP_200_OK, post_res.data)
        self.assertEqual(WorkerPayroll.objects.filter(doc_group_id=pr_grp_id).count(), 2)
        self.assertEqual(
            list(WorkerPayroll.objects.filter(doc_group_id=pr_grp_id).order_by("id").values_list("brigade_id", flat=True)),
            [b1.id, b2.id],
        )

        # Adding 3rd row to existing posted doc via sync must preserve existing & new brigade IDs
        sync_res = self.client.post(
            f"/api/warehouse/documents/{pr_grp_id}/sync/",
            {
                "date": "2026-12-13",
                "header_payload": {"project": self.proj_a.id, "date": "2026-12-13", "payment_method": "CASH"},
                "rows_payload": [
                    {
                        "brigade": b1.id,
                        "worker_or_brigade_name": b1.name,
                        "work_description": "1-qavat suvoq",
                        "accrued_amount_uzs": "1000000.00",
                        "paid_amount_uzs": "500000.00",
                    },
                    {
                        "brigade": b2.id,
                        "worker_or_brigade_name": b2.name,
                        "work_description": "2-qavat g'isht",
                        "accrued_amount_uzs": "2000000.00",
                        "paid_amount_uzs": "1000000.00",
                    },
                    {
                        "brigade": b3.id,
                        "worker_or_brigade_name": b3.name,
                        "work_description": "3-qavat kafel",
                        "accrued_amount_uzs": "1500000.00",
                        "paid_amount_uzs": "0.00",
                    },
                ],
            },
            format="json",
        )
        self.assertEqual(sync_res.status_code, status.HTTP_200_OK, sync_res.data)
        self.assertEqual(
            list(
                WorkerPayroll.objects.filter(doc_group_id=pr_grp_id, is_cancelled=False)
                .order_by("id")
                .values_list("brigade_id", flat=True)
            ),
            [b1.id, b2.id, b3.id],
        )

        # 2. All-materials opening stock batch create (quantity-only default price 0 + positive price)
        cat_arm, _ = MaterialCategory.objects.get_or_create(code="ARMATURA", defaults={"name": "Armatura"})
        mat_arm = Material.objects.create(category=cat_arm, name="Armatura d12", unit="tonna", min_stock_alert=Decimal("2.00"))
        os_batch = self.client.post(
            "/api/warehouse/opening-stocks/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-13",
                "notes": "Omborni bir martada kiritish",
                "items": [
                    {"material": self.mat_beton.id, "quantity": "15.00", "unit_price_uzs": "0"},
                    {"material": mat_arm.id, "quantity": "4.50", "unit_price_uzs": "9000000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(os_batch.status_code, status.HTTP_201_CREATED, os_batch.data)
        self.assertEqual(os_batch.data["count"], 2)
        self.assertEqual(OpeningStock.objects.filter(project=self.proj_a, is_cancelled=False).count(), 2)
        self.assertEqual(ProjectStock.objects.get(project=self.proj_a, material=mat_arm).quantity_remaining, Decimal("4.50"))

        # 3. Dashboard housing cards and GlobalSearchView link separately to /houses and /rent (tab=houses vs tab=rent)
        from apps.finance.services import get_dashboard_cards
        from apps.finance.models import ApartmentAllowance, HousePurchase

        cards = {c["kind"]: c for c in get_dashboard_cards()}
        self.assertEqual(cards["house_purchase"]["route"], "/houses")
        self.assertEqual(cards["apartment_allowance"]["route"], "/rent")

        hp = HousePurchase.objects.create(
            project=self.proj_a,
            owner_name="Test Uy Egasi",
            house_address="Chilonzor 1",
            agreed_price=Decimal("100000000.00"),
            agreed_price_uzs=Decimal("100000000.00"),
            date="2026-12-13",
            created_by=self.superadmin,
        )
        al = ApartmentAllowance.objects.create(
            project=self.proj_a,
            recipient_name="Test Ijarachi",
            period_month="2026-12",
            amount=Decimal("3000000.00"),
            amount_uzs=Decimal("3000000.00"),
            date="2026-12-13",
            created_by=self.superadmin,
        )
        from apps.warehouse.document_service import create_posted_group_for_records

        hp_grp = create_posted_group_for_records(
            doc_type="HOUSE_PURCHASE",
            header_data={"project": self.proj_a.id, "date": "2026-12-13"},
            raw_rows=[],
            records=[hp],
            user=self.superadmin,
        )
        al_grp = create_posted_group_for_records(
            doc_type="ALLOWANCE",
            header_data={"project": self.proj_a.id, "date": "2026-12-13"},
            raw_rows=[],
            records=[al],
            user=self.superadmin,
        )
        gs_hp = self.client.get(f"/api/finance/global-search/?q={hp_grp.doc_number}")
        gs_al = self.client.get(f"/api/finance/global-search/?q={al_grp.doc_number}")
        self.assertEqual(gs_hp.status_code, status.HTTP_200_OK)
        self.assertIn("tab=houses", gs_hp.data["results"][0]["route"])
        self.assertEqual(gs_al.status_code, status.HTTP_200_OK)
        self.assertIn("tab=rent", gs_al.data["results"][0]["route"])

    def test_dashboard_report_excludes_cash_bank_rows_and_food_per_product_cards(self):
        from io import BytesIO
        from openpyxl import load_workbook

        self._auth(self.superadmin)
        food_cat = MaterialCategory.objects.get(code="FOOD")
        meat = Material.objects.create(category=food_cat, name="Mol go'shti", unit="kg")
        flour = Material.objects.create(category=food_cat, name="Un 1-nav", unit="kg")

        # Income + Expense for Meat, Income only for Flour
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": meat.id,
                "supplier": self.supplier.id,
                "quantity": "20.00",
                "unit_price": "95000.00",
                "date": "2026-12-13",
            },
            format="json",
        )
        self.client.post(
            "/api/warehouse/expenses/",
            {"project": self.proj_a.id, "material": meat.id, "quantity": "6.00", "date": "2026-12-13"},
            format="json",
        )
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": flour.id,
                "supplier": self.supplier.id,
                "quantity": "50.00",
                "unit_price": "8000.00",
                "date": "2026-12-13",
            },
            format="json",
        )

        # Dashboard separates FOOD into its own card and keeps materials_count for construction only (BETON + ARMATURA = 2)
        dash = self.client.get("/api/finance/dashboard/").data
        self.assertEqual(dash["summary_totals"]["materials_count"], 2)
        self.assertEqual(dash["summary_totals"]["food_products_count"], 2)
        self.assertEqual(Decimal(dash["summary_totals"]["food_total_cost_uzs"]), Decimal("2300000.00"))
        food_card = next(c for c in dash["cards"] if c["kind"] == "food")
        self.assertEqual(food_card["route"], "/food")

        # Category summary returns separate per-product accounting cards for FOOD
        cat_sum = self.client.get("/api/finance/category-summary/FOOD/").data
        prods = {p["name"]: p for p in cat_sum["products"]}
        self.assertEqual(prods["Mol go'shti"]["brought_quantity"], "20.00")
        self.assertEqual(prods["Mol go'shti"]["used_quantity"], "6.00")
        self.assertEqual(prods["Mol go'shti"]["remaining_quantity"], "14.00")
        self.assertEqual(prods["Mol go'shti"]["total_cost_uzs"], "1900000.00")
        self.assertEqual(prods["Un 1-nav"]["brought_quantity"], "50.00")
        self.assertEqual(prods["Un 1-nav"]["remaining_quantity"], "50.00")

        # Dashboard Excel report omits Naqd puli & Shotdan o'tkazilgan pul rows, includes Oziq-ovqat
        xls_res = self.client.get("/api/reports/export/excel/?report=dashboard")
        self.assertEqual(xls_res.status_code, status.HTTP_200_OK)
        wb = load_workbook(BytesIO(xls_res.content))
        ws = wb.active
        titles = [row[1] for row in ws.iter_rows(values_only=True) if row and len(row) > 1]
        self.assertIn("Oziq-ovqat", titles)
        self.assertNotIn("Naqd puli", titles)
        self.assertNotIn("Shotdan o'tkazilgan pul", titles)

        # Standard materials template includes Beton M150 (B12.5)
        from apps.warehouse.calculator import seed_standard_materials

        seed_standard_materials(user=self.superadmin)
        m150 = Material.objects.get(category__code="BETON", name="Beton M150 (B12.5)")
        self.assertEqual(m150.unit, "kub")
        self.assertEqual(m150.secondary_unit, "tonna")
        self.assertEqual(m150.secondary_per_unit, Decimal("2.300000"))

    def test_material_income_prepayment_overpayment_for_future_purchases(self):
        self._auth(self.superadmin)
        # 1. Single-row batch income with paid_amount_uzs > total (5M purchase, 12M paid => -7M avans)
        res = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-14",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "paid_amount_uzs": "12000000.00",
                "notes": "Avans bilan kirim",
                "items": [
                    {"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "5.00", "unit_price": "1000000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        inc_id = res.data["results"][0]["id"]
        self.assertEqual(res.data["results"][0]["total_price_uzs"], "5000000.00")
        self.assertEqual(res.data["results"][0]["total_paid_uzs"], "12000000.00")
        self.assertEqual(res.data["results"][0]["debt_uzs"], "-7000000.00")

        # 2. Editing a prepaid income via PATCH still works and updates SupplierPayment cleanly
        patch_res = self.client.patch(
            f"/api/warehouse/incomes/{inc_id}/",
            {"paid_amount_uzs": "15000000.00", "notes": "Avans oshirildi"},
            format="json",
        )
        self.assertEqual(patch_res.status_code, status.HTTP_200_OK, patch_res.data)
        self.assertEqual(patch_res.data["debt_uzs"], "-10000000.00")

        # 3. Future unpaid purchase of 10M automatically offsets the 10M avans to 0.00 debt
        self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "1000000.00",
                "paid_amount_uzs": "0.00",
                "date": "2026-12-14",
            },
            format="json",
        )
        from apps.finance.services import get_category_summary

        cat_sum = get_category_summary(self.superadmin, "BETON", project_id=self.proj_a.id)
        self.assertEqual(cat_sum["total_cost_uzs"], "15000000.00")
        self.assertEqual(cat_sum["paid_uzs"], "15000000.00")
        self.assertEqual(cat_sum["debt_uzs"], "0.00")

        # 4. Multi-row batch document (4M + 6M = 10M) with 14M paid puts 4M on row1 and 10M (6M + 4M avans) on last row
        m_res = self.client.post(
            "/api/warehouse/incomes/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-14",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "paid_amount_uzs": "14000000.00",
                "items": [
                    {"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "4.00", "unit_price": "1000000.00"},
                    {"material": self.mat_beton.id, "supplier": self.supplier.id, "quantity": "6.00", "unit_price": "1000000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(m_res.status_code, status.HTTP_201_CREATED, m_res.data)
        self.assertEqual(m_res.data["results"][0]["total_paid_uzs"], "4000000.00")
        self.assertEqual(m_res.data["results"][1]["total_paid_uzs"], "10000000.00")

    def test_operator_can_rename_brigade_and_opening_expense_dashboard_flow(self):
        from apps.finance.models import Brigade, ExpenseType, WorkerPayroll

        # 1. OPENING_EXPENSE expense type exists; operator can rename project brigade and payroll syncs
        self.assertTrue(ExpenseType.objects.filter(code="OPENING_EXPENSE", is_cancelled=False).exists())

        first_brigade = Brigade.objects.create(
            project=self.proj_a, name="1-Ustalar brigadasi", specialty="Usta 1"
        )
        self._auth(self.operator)
        payroll_res = self.client.post(
            "/api/finance/payroll/",
            {
                "project": self.proj_a.id,
                "brigade": first_brigade.id,
                "work_description": "G'isht terish",
                "accrued_amount_uzs": "3000000.00",
                "paid_amount_uzs": "1000000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-14",
            },
            format="json",
        )
        self.assertEqual(payroll_res.status_code, status.HTTP_201_CREATED, payroll_res.data)

        # Operator can rename brigade, and existing payroll name stays synced
        ren_res = self.client.patch(
            f"/api/finance/brigades/{first_brigade.id}/",
            {"name": "Suhrob ustalar brigadasi"},
            format="json",
        )
        self.assertEqual(ren_res.status_code, status.HTTP_200_OK, ren_res.data)
        self.assertEqual(ren_res.data["name"], "Suhrob ustalar brigadasi")
        self.assertEqual(
            WorkerPayroll.objects.get(id=payroll_res.data["id"]).worker_or_brigade_name,
            "Suhrob ustalar brigadasi",
        )
        # Operator still cannot delete a brigade
        self.assertEqual(
            self.client.delete(f"/api/finance/brigades/{first_brigade.id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # 2. Opening expense (Ostatka) + subsequent regular expense both roll into dashboard totals
        open_res = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "OPENING_EXPENSE",
                "title": "Daftardagi avvalgi xarajat qoldig'i",
                "amount": "2500000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-14",
            },
            format="json",
        )
        self.assertEqual(open_res.status_code, status.HTTP_201_CREATED, open_res.data)

        ExpenseType.objects.get_or_create(code="TEXNIKA", defaults={"name": "Texnika ijarasi"})
        sub_res = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "TEXNIKA",
                "title": "Kran ijarasi",
                "amount": "1000000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": "2026-12-14",
            },
            format="json",
        )
        self.assertEqual(sub_res.status_code, status.HTTP_201_CREATED, sub_res.data)

        dash = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}")
        self.assertEqual(dash.status_code, status.HTTP_200_OK)
        self.assertEqual(dash.data["summary_totals"]["opening_expense_uzs"], "2500000.00")
        self.assertEqual(dash.data["summary_totals"]["subsequent_expense_uzs"], "2000000.00")
        self.assertEqual(dash.data["summary_totals"]["extra_expense_uzs"], "1000000.00")

        open_card = next(c for c in dash.data["cards"] if c["kind"] == "opening_expense")
        self.assertEqual(open_card["opening_uzs"], "2500000.00")
        self.assertEqual(open_card["subsequent_uzs"], "2000000.00")
        self.assertEqual(open_card["total_uzs"], "4500000.00")

        exp_res = self.client.get(
            f"/api/reports/export/excel/?report=dashboard&project={self.proj_a.id}"
        )
        self.assertEqual(exp_res.status_code, status.HTTP_200_OK)

    def test_brigade_project_filtering_and_debt_payment(self):
        proj_b = ConstructionProject.objects.create(
            name="O'ktam", code="OK-2", start_date=date(2026, 1, 1), budget_limit=Decimal("500000000.00")
        )
        self._auth(self.operator)

        b_a = self.client.post(
            "/api/finance/brigades/",
            {"project": self.proj_a.id, "name": "G'ishtchilar", "specialty": "G'isht"},
            format="json",
        )
        self.assertEqual(b_a.status_code, status.HTTP_201_CREATED, b_a.data)
        b_b = self.client.post(
            "/api/finance/brigades/",
            {"project": proj_b.id, "name": "Suvoqchilar", "specialty": "Suvoq"},
            format="json",
        )
        self.assertEqual(b_b.status_code, status.HTTP_201_CREATED, b_b.data)

        # Duplicate name blocked in same project, allowed in another project
        dup_same = self.client.post(
            "/api/finance/brigades/",
            {"project": self.proj_a.id, "name": "g'ishtchilar"},
            format="json",
        )
        self.assertEqual(dup_same.status_code, status.HTTP_400_BAD_REQUEST)
        dup_other = self.client.post(
            "/api/finance/brigades/",
            {"project": proj_b.id, "name": "G'ishtchilar"},
            format="json",
        )
        self.assertEqual(dup_other.status_code, status.HTTP_201_CREATED, dup_other.data)

        # Project-scoped brigade catalog + payroll cards + dashboard cards exclude proj_b's brigades
        list_a = self.client.get(f"/api/finance/brigades/?project={self.proj_a.id}")
        self.assertEqual(list_a.status_code, status.HTTP_200_OK)
        ids_a = {r["id"] for r in list_a.data}
        self.assertIn(b_a.data["id"], ids_a)
        self.assertNotIn(b_b.data["id"], ids_a)

        # Accrue work with partial pay on b_a, then settle debt directly (accrued=0, paid=4M)
        work_res = self.client.post(
            "/api/finance/payroll/",
            {
                "project": self.proj_a.id,
                "brigade": b_a.data["id"],
                "work_description": "Fasad terish",
                "accrued_amount_uzs": "5000000.00",
                "paid_amount_uzs": "1000000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-25",
            },
            format="json",
        )
        self.assertEqual(work_res.status_code, status.HTTP_201_CREATED, work_res.data)

        pay_list_before = self.client.get(f"/api/finance/payroll/?project={self.proj_a.id}")
        by_br_before = pay_list_before.data["by_brigade"]
        self.assertFalse(any(c["brigade_id"] == b_b.data["id"] for c in by_br_before))
        card_before = next(c for c in by_br_before if c["brigade_id"] == b_a.data["id"])
        self.assertEqual(card_before["debt_uzs"], "4000000.00")

        settle_res = self.client.post(
            "/api/finance/payroll/",
            {
                "project": self.proj_a.id,
                "brigade": b_a.data["id"],
                "work_description": "Qarz to'lovi",
                "accrued_amount_uzs": "0.00",
                "paid_amount_uzs": "4000000.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-25",
            },
            format="json",
        )
        self.assertEqual(settle_res.status_code, status.HTTP_201_CREATED, settle_res.data)

        dash_a = self.client.get(f"/api/finance/dashboard/?project={self.proj_a.id}")
        self.assertEqual(dash_a.status_code, status.HTTP_200_OK)
        self.assertFalse(any(c["brigade_id"] == b_b.data["id"] for c in dash_a.data["brigade_cards"]))
        card_after = next(c for c in dash_a.data["brigade_cards"] if c["brigade_id"] == b_a.data["id"])
        self.assertEqual(card_after["accrued_uzs"], "5000000.00")
        self.assertEqual(card_after["paid_uzs"], "5000000.00")
        self.assertEqual(card_after["debt_uzs"], "0.00")

        # Creating brigade without project is rejected, and linking cross-project brigade on payroll is blocked
        no_proj_br = self.client.post(
            "/api/finance/brigades/",
            {"name": "Umumiy brigada"},
            format="json",
        )
        self.assertEqual(no_proj_br.status_code, status.HTTP_400_BAD_REQUEST)

        cross_payroll = self.client.post(
            "/api/finance/payroll/",
            {
                "project": proj_b.id,
                "brigade": b_a.data["id"],
                "work_description": "Boshqa loyihadan",
                "accrued_amount_uzs": "100000.00",
                "paid_amount_uzs": "0.00",
                "currency": Currency.UZS,
                "exchange_rate": "1.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-26",
            },
            format="json",
        )
        self.assertEqual(cross_payroll.status_code, status.HTTP_400_BAD_REQUEST)

        # Brand-new project starts completely isolated: 0 brigades and 0 payroll accounting from existing projects
        self._auth(self.superadmin)
        new_proj = self.client.post(
            "/api/projects/",
            {"name": "Yangi Obyekt", "code": "NEW-3", "start_date": "2026-12-26", "status": "ACTIVE"},
            format="json",
        )
        self.assertEqual(new_proj.status_code, status.HTTP_201_CREATED, new_proj.data)
        new_pid = new_proj.data["id"]

        br_new = self.client.get(f"/api/finance/brigades/?project={new_pid}")
        self.assertEqual(br_new.status_code, status.HTTP_200_OK)
        self.assertEqual(br_new.data, [])

        pay_new = self.client.get(f"/api/finance/payroll/?project={new_pid}")
        self.assertEqual(pay_new.status_code, status.HTTP_200_OK)
        self.assertEqual(pay_new.data["results"], [])
        self.assertEqual(pay_new.data["by_brigade"], [])
        self.assertEqual(pay_new.data["totals"]["accrued_uzs"], "0.00")

        dash_new = self.client.get(f"/api/finance/dashboard/?project={new_pid}")
        self.assertEqual(dash_new.status_code, status.HTTP_200_OK)
        self.assertEqual(dash_new.data["brigade_cards"], [])
        self.assertEqual(dash_new.data["summary_totals"]["payroll_accrued_uzs"], "0.00")
        self.assertEqual(dash_new.data["summary_totals"]["payroll_debt_uzs"], "0.00")

        # Migration 0013 splits multi-project legacy brigades cleanly per project and archives empty templates
        import importlib
        from django.apps import apps as django_apps
        from apps.finance.models import Brigade, WorkerPayroll

        iso_mod = importlib.import_module("apps.finance.migrations.0013_isolate_brigades_per_project")
        legacy_shared = Brigade.objects.create(project=None, name="Umumiy Brigada", specialty="Monolit")
        legacy_tpl = Brigade.objects.create(project=None, name="99-Ustalar brigadasi", created_by=None)
        WorkerPayroll.objects.create(
            project=self.proj_a, brigade=legacy_shared, worker_or_brigade_name=legacy_shared.name,
            accrued_amount_uzs=Decimal("1000000.00"), paid_amount_uzs=Decimal("0.00"), date=date(2026, 12, 26),
        )
        WorkerPayroll.objects.create(
            project=proj_b, brigade=legacy_shared, worker_or_brigade_name=legacy_shared.name,
            accrued_amount_uzs=Decimal("2000000.00"), paid_amount_uzs=Decimal("0.00"), date=date(2026, 12, 26),
        )
        iso_mod.isolate_brigades_per_project(django_apps, None)
        legacy_shared.refresh_from_db()
        legacy_tpl.refresh_from_db()
        self.assertEqual(legacy_shared.project_id, self.proj_a.id)
        self.assertTrue(legacy_tpl.is_cancelled)
        cloned = Brigade.objects.filter(project=proj_b, name="Umumiy Brigada", is_cancelled=False).first()
        self.assertIsNotNone(cloned)
        self.assertEqual(
            WorkerPayroll.objects.get(project=proj_b, worker_or_brigade_name="Umumiy Brigada").brigade_id,
            cloned.id,
        )

    def test_audit_security_and_financial_edge_cases(self):
        from apps.reports.accounting_reports import build_akt_sverki_report
        from apps.reports.views import _safe_excel_val
        from apps.warehouse.models import InventoryAudit, MaterialReturn, ProjectStock

        op2 = User.objects.create_user("op2_1c", password="password123", role=UserRole.OPERATOR, full_name="Op2")
        proj_b = ConstructionProject.objects.create(
            name="Yunusobod 5", code="YN-5", start_date=date(2026, 1, 1), budget_limit=Decimal("500000000.00")
        )
        cat_sem = MaterialCategory.objects.create(
            code="SEMENT", name="Sement", unit_label="qop", secondary_unit_label="tonna", display_order=3
        )
        mat_sem = Material.objects.create(
            category=cat_sem,
            name="Sement M400",
            unit="qop",
            secondary_unit="tonna",
            secondary_per_unit=Decimal("0.050000"),
        )

        # 1. Operator A creates income, brigade, house; Operator B cannot hijack them via IDOR or writable doc_group
        self._auth(self.operator)
        inc_a = self.client.post(
            "/api/warehouse/incomes/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "10.00",
                "unit_price": "100000.00",
                "paid_amount_uzs": "0.00",
                "date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(inc_a.status_code, status.HTTP_201_CREATED, inc_a.data)
        br_a = self.client.post(
            "/api/finance/brigades/",
            {"project": self.proj_a.id, "name": "Brigada A"},
            format="json",
        )
        self.assertEqual(br_a.status_code, status.HTTP_201_CREATED)

        self._auth(op2)
        idor_pay = self.client.post(
            "/api/finance/supplier-payments/",
            {
                "project": self.proj_a.id,
                "supplier": self.supplier.id,
                "category": self.cat_beton.id,
                "material_income": inc_a.data["id"],
                "amount": "100000.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(idor_pay.status_code, status.HTTP_403_FORBIDDEN)

        idor_br = self.client.patch(
            f"/api/finance/brigades/{br_a.data['id']}/",
            {"name": "Hijacked"},
            format="json",
        )
        self.assertEqual(idor_br.status_code, status.HTTP_403_FORBIDDEN)

        # Writable doc_group attempt is ignored because doc_group is read_only
        own_exp = self.client.post(
            "/api/finance/expenses/",
            {
                "doc_group": inc_a.data["doc_group"],
                "project": self.proj_a.id,
                "title": "Kran",
                "amount": "50000.00",
                "payment_method": PaymentMethod.CASH,
                "date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(own_exp.status_code, status.HTTP_201_CREATED)
        self.assertNotEqual(own_exp.data["doc_group"], inc_a.data["doc_group"])

        # 2. WorkerPayroll batch converts USD and keeps row-level notes; PATCH converts USD and enforces >0 guard
        self._auth(self.superadmin)
        pr_batch = self.client.post(
            "/api/finance/payroll/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-20",
                "currency": Currency.USD,
                "exchange_rate": "12500.00",
                "payment_method": PaymentMethod.CASH,
                "items": [
                    {
                        "worker_or_brigade_name": "Dollar Usta",
                        "accrued_amount_uzs": "100.00",
                        "paid_amount_uzs": "40.00",
                        "notes": "Qator izohi",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(pr_batch.status_code, status.HTTP_201_CREATED, pr_batch.data)
        self.assertEqual(pr_batch.data["results"][0]["accrued_amount_uzs"], "1250000.00")
        self.assertEqual(pr_batch.data["results"][0]["paid_amount_uzs"], "500000.00")
        self.assertEqual(pr_batch.data["results"][0]["notes"], "Qator izohi")

        pr_id = pr_batch.data["results"][0]["id"]
        pr_zero = self.client.patch(
            f"/api/finance/payroll/{pr_id}/",
            {"accrued_amount_uzs": "0.00", "paid_amount_uzs": "0.00", "currency": Currency.UZS},
            format="json",
        )
        self.assertEqual(pr_zero.status_code, status.HTTP_400_BAD_REQUEST)
        pr_patch = self.client.patch(
            f"/api/finance/payroll/{pr_id}/",
            {"currency": Currency.USD, "exchange_rate": "12500.00", "paid_amount_uzs": "100.00"},
            format="json",
        )
        self.assertEqual(pr_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(pr_patch.data["paid_amount_uzs"], "1250000.00")

        # 3. HousePurchase overpayment rejected on creation
        bad_house = self.client.post(
            "/api/finance/house-purchases/",
            {
                "project": self.proj_a.id,
                "owner_name": "Vali",
                "house_address": "1-uy",
                "agreed_price": "1000000.00",
                "paid_amount_uzs": "1500000.00",
                "date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(bad_house.status_code, status.HTTP_400_BAD_REQUEST)

        # 4. OpeningStock PATCH with input_unit keeps valuation intact (no double division)
        os_res = self.client.post(
            "/api/warehouse/opening-stocks/",
            {
                "project": self.proj_a.id,
                "material": mat_sem.id,
                "input_unit": "tonna",
                "input_quantity": "2.00",
                "unit_price_uzs": "800000.00",
                "date": "2026-12-19",
                "notes": "Eski qoldiq",
            },
            format="json",
        )
        self.assertEqual(os_res.status_code, status.HTTP_201_CREATED, os_res.data)
        self.assertEqual(os_res.data["total_value_uzs"], "1600000.00")
        os_patch = self.client.patch(
            f"/api/warehouse/opening-stocks/{os_res.data['id']}/",
            {"notes": "Yangilangan izoh"},
            format="json",
        )
        self.assertEqual(os_patch.status_code, status.HTTP_200_OK, os_patch.data)
        self.assertEqual(os_patch.data["total_value_uzs"], "1600000.00")

        # 5. MaterialTransfer full depletion zeroes source valuation and transfers exact value; Return & Audit block PATCH/DELETE
        tr_full = self.client.post(
            "/api/warehouse/transfers/",
            {
                "from_project": self.proj_a.id,
                "to_project": proj_b.id,
                "material": mat_sem.id,
                "quantity": "40.00",
                "date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(tr_full.status_code, status.HTTP_201_CREATED, tr_full.data)
        st_a = ProjectStock.objects.get(project=self.proj_a, material=mat_sem)
        st_b = ProjectStock.objects.get(project=proj_b, material=mat_sem)
        self.assertEqual(st_a.total_value_uzs, Decimal("0.00"))
        self.assertEqual(st_b.total_value_uzs, Decimal("1600000.00"))

        ret_res = self.client.post(
            "/api/warehouse/returns/",
            {
                "project": self.proj_a.id,
                "material": self.mat_beton.id,
                "supplier": self.supplier.id,
                "quantity": "2.00",
                "unit_price_uzs": "100000.00",
                "date": "2026-12-20",
            },
            format="json",
        )
        self.assertEqual(ret_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(
            self.client.patch(f"/api/warehouse/returns/{ret_res.data['id']}/", {"notes": "x"}, format="json").status_code,
            status.HTTP_405_METHOD_NOT_ALLOWED,
        )
        self.assertEqual(
            self.client.delete(f"/api/warehouse/returns/{ret_res.data['id']}/").status_code,
            status.HTTP_405_METHOD_NOT_ALLOWED,
        )
        ret_cancel = self.client.post(
            f"/api/warehouse/returns/{ret_res.data['id']}/cancel/",
            {"cancel_reason": "Noto'g'ri vozvrat"},
            format="json",
        )
        self.assertEqual(ret_cancel.status_code, status.HTTP_200_OK)

        # 6. Cancelling single child auto-cancels parent DocumentGroup (excluded from active list)
        self.client.post(
            f"/api/warehouse/incomes/{inc_a.data['id']}/cancel/",
            {"cancel_reason": "Bekor tekshiruvi"},
            format="json",
        )
        grp = self.client.get(f"/api/warehouse/documents/{inc_a.data['doc_group']}/")
        self.assertTrue(grp.data["is_cancelled"])
        self.assertEqual(grp.data["status"], "CANCELLED")
        active_list = self.client.get("/api/warehouse/documents/?doc_type=INCOME&is_cancelled=false")
        self.assertFalse(any(d["id"] == inc_a.data["doc_group"] for d in active_list.data["results"]))

        # 7. Excel formula injection & Akt sverki Saldo numbering
        self.assertEqual(_safe_excel_val("\n=CMD()"), "'\n=CMD()")
        self.assertEqual(_safe_excel_val(" =1+1"), "' =1+1")
        _, _, _, akt_rows, _, _ = build_akt_sverki_report(
            [self.proj_a.id], None, date(2026, 12, 20), date(2026, 12, 20), supplier_id=self.supplier.id
        )
        if akt_rows and akt_rows[0][0] == "-":
            self.assertEqual(akt_rows[1][0], 1)

        # 8. full_clean reset succeeds with non-system ExpenseType created by another user
        self._auth(self.operator)
        self._auth(self.superadmin)
        et_custom = self.client.post(
            "/api/finance/expense-types/",
            {"code": "TEMP_CUSTOM", "name": "Vaqtinchalik"},
            format="json",
        )
        self.assertEqual(et_custom.status_code, status.HTTP_201_CREATED)
        from apps.finance.models import ExpenseType

        ExpenseType.objects.filter(pk=et_custom.data["id"]).update(created_by=op2)
        from apps.users.models import SystemSettings

        SystemSettings.objects.update_or_create(pk=1, defaults={"is_test_mode": True})
        rst = self.client.post(
            "/api/auth/settings/reset-data/",
            {
                "scope": "full_clean",
                "current_password": "password123",
                "confirm_text": "TOZALASH",
                "switch_to_real_mode": True,
            },
            format="json",
        )
        self.assertEqual(rst.status_code, status.HTTP_200_OK, rst.data)

    def test_post_review_security_money_and_db_invariants(self):
        from apps.finance.models import Brigade, ProjectExpense, WorkerPayroll
        from apps.finance.services import get_monthly_summary
        from apps.reports.accounting_reports import build_kassa_kitobi_report, build_osv_report
        from apps.users.models import SystemSettings
        from apps.warehouse.models import ProjectStock
        from apps.warehouse.services import create_material_income, create_material_return

        # 1. MaterialReturn.save() preserves full-depletion dust total_value_uzs
        self._auth(self.operator)
        inc_dust = create_material_income(
            {
                "project": self.proj_a,
                "material": self.mat_beton,
                "supplier": self.supplier,
                "quantity": Decimal("3.00"),
                "unit_price": Decimal("333333.33"),
                "currency": Currency.UZS,
                "exchange_rate": Decimal("1.00"),
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": date(2026, 12, 10),
            },
            self.operator,
        )
        # Force a 0.01 dust mismatch in stock total_value_uzs (1,000,000.00 vs 3 * 333,333.33 = 999,999.99)
        stock = ProjectStock.objects.get(project=self.proj_a, material=self.mat_beton)
        stock.total_value_uzs = Decimal("1000000.00")
        stock.save(update_fields=["total_value_uzs"])
        ret = create_material_return(
            {
                "project": self.proj_a,
                "material": self.mat_beton,
                "supplier": self.supplier,
                "quantity": Decimal("3.00"),
                "unit_price_uzs": stock.average_unit_price_uzs,
                "refund_method": "CASH_REFUND",
                "date": date(2026, 12, 15),
            },
            self.operator,
        )
        self.assertEqual(ret.total_uzs, Decimal("1000000.00"))
        stock.refresh_from_db()
        self.assertEqual(stock.total_value_uzs, Decimal("0.00"))
        self.assertTrue(inc_dust.id)

        # 2. OSV & Kassa Kitobi pre-period opening balance + Monthly summary includes CASH_REFUND return
        _, _, _, osv_rows, _, _ = build_osv_report(
            [self.proj_a.id], None, date(2026, 12, 12), date(2026, 12, 20)
        )
        self.assertTrue(any(r[2] == "Beton M350" and r[5] == Decimal("999999.99") and r[9] == Decimal("1000000.00") for r in osv_rows))
        _, _, _, kassa_rows, _, _ = build_kassa_kitobi_report(
            [self.proj_a.id], None, date(2026, 12, 15), date(2026, 12, 20)
        )
        self.assertTrue(any("Tovar qaytarish" in str(r[4]) for r in kassa_rows))
        monthly = get_monthly_summary(self.superadmin, year=2026, project_id=self.proj_a.id)
        dec_m = next((m for m in monthly["months"] if m["month"] == 12), None)
        self.assertIsNotNone(dec_m)
        self.assertGreaterEqual(Decimal(dec_m["cash_revenue_uzs"]), Decimal("1000000.00"))

        # 3. doc_group mass-assignment ignored on PATCH
        SystemSettings.objects.update_or_create(pk=1, defaults={"allow_operator_edit": True})
        other_op = User.objects.create_user("op_other_doc", password="password123", role=UserRole.OPERATOR)
        exp_other = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "OTHER",
                "title": "Boshqa operator hujjati",
                "amount": "50000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": "2026-12-16",
            },
            format="json",
        )
        victim_grp = exp_other.data["doc_group"]
        self._auth(other_op)
        own_exp = self.client.post(
            "/api/finance/expenses/",
            {
                "project": self.proj_a.id,
                "category": "OTHER",
                "title": "Mening xarajatim",
                "amount": "10000.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": "2026-12-16",
            },
            format="json",
        )
        own_grp = own_exp.data["doc_group"]
        patch_exp = self.client.patch(
            f"/api/finance/expenses/{own_exp.data['id']}/",
            {"doc_group": victim_grp, "title": "Yangilangan"},
            format="json",
        )
        self.assertEqual(patch_exp.status_code, status.HTTP_200_OK)
        self.assertEqual(ProjectExpense.objects.get(pk=own_exp.data["id"]).doc_group_id, own_grp)

        # 4. USD PAYROLL DocumentGroup unpost + re-post does not double-multiply by exchange_rate
        brig = Brigade.objects.create(project=self.proj_a, name="USD Brigada", created_by=other_op)
        pay_batch = self.client.post(
            "/api/finance/payroll/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-17",
                "currency": "USD",
                "exchange_rate": "12500.00",
                "payment_method": "CASH",
                "items": [
                    {
                        "brigade": brig.id,
                        "worker_or_brigade_name": brig.name,
                        "work_description": "Qolip",
                        "accrued_amount_uzs": "100.00",
                        "paid_amount_uzs": "50.00",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(pay_batch.status_code, status.HTTP_201_CREATED, pay_batch.data)
        grp_id = pay_batch.data["doc_group"]
        self.assertEqual(
            WorkerPayroll.objects.get(pk=pay_batch.data["results"][0]["id"]).accrued_amount_uzs,
            Decimal("1250000.00"),
        )
        self._auth(self.superadmin)
        self.assertEqual(self.client.post(f"/api/warehouse/documents/{grp_id}/unpost/", {}, format="json").status_code, 200)
        self.assertEqual(self.client.post(f"/api/warehouse/documents/{grp_id}/post/", {}, format="json").status_code, 200)
        reposted = WorkerPayroll.objects.get(doc_group_id=grp_id, is_cancelled=False)
        self.assertEqual(reposted.accrued_amount_uzs, Decimal("1250000.00"))
        self.assertEqual(reposted.paid_amount_uzs, Decimal("625000.00"))

        # 5. Non-dict JSON body on batch & DocumentGroupViewSet returns 400 (not 500)
        for url in (
            "/api/finance/expenses/batch/",
            "/api/finance/revenues/batch/",
            "/api/finance/supplier-payments/batch/",
            "/api/warehouse/expenses/batch/",
            "/api/warehouse/transfers/batch/",
            "/api/warehouse/opening-stocks/batch/",
            "/api/warehouse/documents/",
        ):
            bad_res = self.client.post(url, ["bad"], format="json")
            self.assertEqual(bad_res.status_code, status.HTTP_400_BAD_REQUEST, f"{url} -> {bad_res.status_code}")

        # 6. BrigadePermission blocks operator from editing shared template used by another operator
        shared_brig = Brigade.objects.create(project=self.proj_a, name="Shablon brigada", created_by=None)
        self._auth(self.operator)
        self.client.post(
            "/api/finance/payroll/",
            {
                "project": self.proj_a.id,
                "brigade": shared_brig.id,
                "work_description": "Beton",
                "accrued_amount_uzs": "100000.00",
                "paid_amount_uzs": "0.00",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "date": "2026-12-18",
            },
            format="json",
        )
        self._auth(other_op)
        blocked_ren = self.client.patch(
            f"/api/finance/brigades/{shared_brig.id}/",
            {"name": "O'g'irlangan nom"},
            format="json",
        )
        self.assertEqual(blocked_ren.status_code, status.HTTP_403_FORBIDDEN)

        # 7. Untrusted Origin rejected on cookie refresh/logout (CSRF guard)
        anon_client = APIClient()
        csrf_res = anon_client.post(
            "/api/auth/refresh/",
            {},
            format="json",
            HTTP_ORIGIN="https://evil.example",
        )
        self.assertEqual(csrf_res.status_code, status.HTTP_403_FORBIDDEN)

        # 8. Cancelling last active child individually cancels parent DocumentGroup; unpost stays DRAFT
        from django.test import override_settings
        from apps.finance.services import get_dashboard_summary
        from apps.warehouse.models import DocumentGroup

        self._auth(self.superadmin)
        two_exp = self.client.post(
            "/api/finance/expenses/batch/",
            {
                "project": self.proj_a.id,
                "date": "2026-12-19",
                "currency": "UZS",
                "exchange_rate": "1.00",
                "payment_method": "CASH",
                "items": [
                    {"category": "OTHER", "title": "Qator-1", "amount": "10000.00"},
                    {"category": "OTHER", "title": "Qator-2", "amount": "20000.00"},
                ],
            },
            format="json",
        )
        self.assertEqual(two_exp.status_code, status.HTTP_201_CREATED, two_exp.data)
        g2_id = two_exp.data["doc_group"]
        r1_id, r2_id = two_exp.data["results"][0]["id"], two_exp.data["results"][1]["id"]
        self.assertEqual(
            self.client.post(f"/api/finance/expenses/{r1_id}/cancel/", {"cancel_reason": "1-qator xato"}, format="json").status_code,
            200,
        )
        g2 = DocumentGroup.objects.get(pk=g2_id)
        self.assertFalse(g2.is_cancelled)
        self.assertEqual(g2.status, "POSTED")
        self.assertEqual(
            self.client.post(f"/api/finance/expenses/{r2_id}/cancel/", {"cancel_reason": "2-qator xato"}, format="json").status_code,
            200,
        )
        g2.refresh_from_db()
        self.assertTrue(g2.is_cancelled)
        self.assertEqual(g2.status, "CANCELLED")

        # 9. Dashboard cache caches repeat reads and invalidates immediately on mutation
        from apps.realtime.broadcast import invalidate_dashboard_cache

        invalidate_dashboard_cache()
        with override_settings(DASHBOARD_CACHE_TTL=30):
            s1 = get_dashboard_summary(self.superadmin, project_id=self.proj_a.id)
            prev_extra = Decimal(s1["summary_totals"]["extra_expense_uzs"])
            with self.assertNumQueries(0):
                # Only cache hit (LocMemCache uses 0 SQL queries)
                s2 = get_dashboard_summary(self.superadmin, project_id=self.proj_a.id)
            self.assertEqual(s2["summary_totals"]["extra_expense_uzs"], s1["summary_totals"]["extra_expense_uzs"])
            with self.captureOnCommitCallbacks(execute=True):
                add_res = self.client.post(
                    "/api/finance/expenses/",
                    {
                        "project": self.proj_a.id,
                        "category": "OTHER",
                        "title": "Cache Invalidation Check",
                        "amount": "5000.00",
                        "currency": "UZS",
                        "exchange_rate": "1.00",
                        "payment_method": "CASH",
                        "date": "2026-12-19",
                    },
                    format="json",
                )
            self.assertEqual(add_res.status_code, status.HTTP_201_CREATED)
            s3 = get_dashboard_summary(self.superadmin, project_id=self.proj_a.id)
            self.assertEqual(Decimal(s3["summary_totals"]["extra_expense_uzs"]), prev_extra + Decimal("5000.00"))

        # 10. ?project=all behaves identically to omitted project filter on dashboard and brigades
        dash_none = self.client.get("/api/finance/dashboard/")
        dash_all = self.client.get("/api/finance/dashboard/?project=all")
        self.assertEqual(dash_all.status_code, status.HTTP_200_OK)
        self.assertEqual(dash_all.data["summary_totals"], dash_none.data["summary_totals"])
        br_none = self.client.get("/api/finance/brigades/")
        br_all = self.client.get("/api/finance/brigades/?project=all")
        self.assertEqual(br_all.status_code, status.HTTP_200_OK)
        self.assertEqual(len(br_all.data), len(br_none.data))













