import secrets
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.core.cache import cache
from django.core.management import call_command
from django.db import transaction
from rest_framework import generics, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.finance.models import (
    ApartmentAllowance,
    Brigade,
    Debtor,
    DebtorPayment,
    DirectorCashFlow,
    ExpenseType,
    HousePurchase,
    HousePurchasePayment,
    OpeningSupplierDebt,
    ProjectExpense,
    ProjectRevenue,
    SupplierPayment,
    WorkerPayroll,
)
from apps.projects.models import ConstructionProject
from apps.realtime.models import AuditLog
from apps.users.models import SystemSettings, User, UserRole
from apps.users.permissions import IsSuperAdmin
from apps.users.serializers import (
    ChangePasswordSerializer,
    CustomTokenObtainPairSerializer,
    ProfileSerializer,
    ResetTestDataSerializer,
    SystemSettingsSerializer,
    UserSerializer,
    revoke_user_refresh_tokens,
)
from apps.warehouse.models import (
    DocumentGroup,
    InventoryAudit,
    Material,
    MaterialCategory,
    MaterialExpense,
    MaterialIncome,
    MaterialReturn,
    MaterialTransfer,
    OpeningStock,
    ProjectStock,
    Supplier,
)

REFRESH_COOKIE_NAME = "qurilish_refresh"
REFRESH_COOKIE_MAX_AGE = int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds())


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=REFRESH_COOKIE_MAX_AGE,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="Strict",
        path="/api/auth/",
    )


def _origin_is_trusted(request) -> bool:
    """Validate Origin/Referer on cookie-based auth mutations to stop cross-origin CSRF."""
    origin = (request.META.get("HTTP_ORIGIN") or "").strip().rstrip("/")
    if not origin:
        referer = (request.META.get("HTTP_REFERER") or "").strip()
        if referer and "://" in referer:
            origin = "/".join(referer.split("/", 3)[:3]).rstrip("/")
    if not origin:
        return True
    allowed = {o.rstrip("/") for o in getattr(settings, "CSRF_TRUSTED_ORIGINS", [])}
    allowed.add(f"{request.scheme}://{request.get_host()}".rstrip("/"))
    return origin in allowed


class LoginView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer
    throttle_scope = "login"

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        refresh = response.data.pop("refresh", None)
        if refresh:
            _set_refresh_cookie(response, refresh)
        return response


class RefreshView(TokenRefreshView):
    permission_classes = [AllowAny]
    throttle_scope = "login"

    def post(self, request, *args, **kwargs):
        if not _origin_is_trusted(request):
            return Response({"detail": "Ishonchsiz origin."}, status=status.HTTP_403_FORBIDDEN)
        body_refresh = request.data.get("refresh") if isinstance(request.data, dict) else None
        raw_refresh = request.COOKIES.get(REFRESH_COOKIE_NAME) or body_refresh
        if not raw_refresh:
            return Response({"detail": "Refresh token topilmadi."}, status=status.HTTP_401_UNAUTHORIZED)
        try:
            pre_token = RefreshToken(raw_refresh)
            user = User.objects.prefetch_related("assigned_projects").get(pk=pre_token["user_id"], is_active=True)
        except (TokenError, User.DoesNotExist, KeyError, TypeError):
            return Response({"detail": "Foydalanuvchi topilmadi yoki token yaroqsiz."}, status=status.HTTP_401_UNAUTHORIZED)

        serializer = self.get_serializer(data={"refresh": raw_refresh})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as exc:
            raise InvalidToken(exc.args[0])

        data = dict(serializer.validated_data)
        new_refresh = data.pop("refresh", None)
        data["user"] = UserSerializer(user).data

        response = Response(data, status=status.HTTP_200_OK)
        if new_refresh:
            _set_refresh_cookie(response, new_refresh)
        return response


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        if not _origin_is_trusted(request):
            return Response({"detail": "Ishonchsiz origin."}, status=status.HTTP_403_FORBIDDEN)
        body_refresh = request.data.get("refresh") if isinstance(request.data, dict) else None
        raw_refresh = request.COOKIES.get(REFRESH_COOKIE_NAME) or body_refresh
        if raw_refresh:
            try:
                RefreshToken(raw_refresh).blacklist()
            except (TokenError, Exception):
                pass
        response = Response({"detail": "Tizimdan chiqildi."}, status=status.HTTP_200_OK)
        response.delete_cookie(REFRESH_COOKIE_NAME, path="/api/auth/", samesite="Strict")
        return response


class WsTicketView(APIView):
    """Issues a 20-second single-use opaque WebSocket ticket so JWTs never travel in URL query strings."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        ticket = secrets.token_urlsafe(32)
        cache.set(f"ws_ticket:{ticket}", request.user.id, timeout=20)
        return Response({"ticket": ticket}, status=status.HTTP_201_CREATED)


class MeView(generics.RetrieveUpdateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = ProfileSerializer

    def get_object(self):
        return User.objects.prefetch_related("assigned_projects").get(pk=self.request.user.pk)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = request.user
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])

        # Revoke all previous refresh sessions across devices, then mint a fresh cookie for this session
        revoke_user_refresh_tokens(user)
        new_refresh = RefreshToken.for_user(user)
        response = Response(
            {"detail": "Parol muvaffaqiyatli o'zgartirildi. Boshqa qurilmalardagi sessiyalar yopildi."},
            status=status.HTTP_200_OK,
        )
        _set_refresh_cookie(response, str(new_refresh))
        return response


class SystemSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def _build_payload(self, obj: SystemSettings, user: User) -> dict:
        data = SystemSettingsSerializer(obj).data
        if user.role == UserRole.SUPERADMIN:
            db_engine = settings.DATABASES["default"]["ENGINE"].rsplit(".", 1)[-1]
            ch_backend = settings.CHANNEL_LAYERS["default"]["BACKEND"].rsplit(".", 1)[-1]
            data["system_info"] = {
                "db_engine": db_engine,
                "channel_backend": ch_backend,
                "active_users_count": User.objects.filter(is_active=True).count(),
                "projects_count": ConstructionProject.objects.filter(is_cancelled=False).count(),
                "suppliers_count": Supplier.objects.filter(is_cancelled=False).count(),
                "materials_count": Material.objects.filter(is_cancelled=False).count(),
                "transactions_count": (
                    MaterialIncome.objects.count()
                    + MaterialExpense.objects.count()
                    + MaterialTransfer.objects.count()
                    + SupplierPayment.objects.count()
                    + WorkerPayroll.objects.count()
                    + ProjectExpense.objects.count()
                    + ProjectRevenue.objects.count()
                    + HousePurchase.objects.count()
                    + HousePurchasePayment.objects.count()
                    + ApartmentAllowance.objects.count()
                    + DirectorCashFlow.objects.count()
                    + Debtor.objects.count()
                    + DebtorPayment.objects.count()
                    + OpeningSupplierDebt.objects.count()
                    + OpeningStock.objects.count()
                ),
            }
        return data

    def get(self, request):
        obj = SystemSettings.get_solo()
        return Response(self._build_payload(obj, request.user))

    def patch(self, request):
        if request.user.role != UserRole.SUPERADMIN:
            return Response(
                {"detail": "Tizim sozlamalarini faqat Superadmin o'zgartira oladi."},
                status=status.HTTP_403_FORBIDDEN,
            )
        obj = SystemSettings.get_solo()
        serializer = SystemSettingsSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(self._build_payload(obj, request.user))

    def put(self, request):
        return self.patch(request)


class ResetTestDataView(APIView):
    """Superadmin-only, password + phrase protected reset from Test Mode to Real Production."""

    permission_classes = [IsSuperAdmin]

    @transaction.atomic
    def post(self, request):
        sys_settings, _ = SystemSettings.objects.select_for_update().get_or_create(pk=1)
        if not sys_settings.is_test_mode:
            return Response(
                {
                    "detail": (
                        "Tizim hozir 'Real ish rejimi'da. Xavfsizlik uchun bazani tozalash faqat "
                        "'Sinov (Test) rejimi' yoqilganda ruxsat etiladi."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ResetTestDataSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        scope = serializer.validated_data["scope"]
        switch_to_real = serializer.validated_data["switch_to_real_mode"]

        deleted = {}
        # Strict leaf-to-root order respecting on_delete=PROTECT foreign keys
        for key, model in [
            ("audit_logs", AuditLog),
            ("supplier_payments", SupplierPayment),
            ("opening_supplier_debts", OpeningSupplierDebt),
            ("debtor_payments", DebtorPayment),
            ("debtors", Debtor),
            ("director_cash_flows", DirectorCashFlow),
            ("house_purchase_payments", HousePurchasePayment),
            ("apartment_allowances", ApartmentAllowance),
            ("house_purchases", HousePurchase),
            ("worker_payrolls", WorkerPayroll),
            ("project_expenses", ProjectExpense),
            ("project_revenues", ProjectRevenue),
            ("material_transfers", MaterialTransfer),
            ("material_expenses", MaterialExpense),
            ("material_returns", MaterialReturn),
            ("inventory_audits", InventoryAudit),
            ("material_incomes", MaterialIncome),
            ("opening_stocks", OpeningStock),
            ("document_groups", DocumentGroup),
            ("project_stocks", ProjectStock),
        ]:
            count, _ = model.objects.all().delete()
            deleted[key] = count

        if scope == "full_clean":
            for key, model in [
                ("brigades", Brigade),
                ("materials", Material),
                ("suppliers", Supplier),
                ("projects", ConstructionProject),
            ]:
                count, _ = model.objects.all().delete()
                deleted[key] = count
            deleted["custom_expense_types"], _ = ExpenseType.objects.filter(is_system=False).delete()
            ExpenseType.objects.filter(is_system=True).update(created_by=None, cancelled_by=None)
            deleted["custom_categories"], _ = MaterialCategory.objects.filter(is_system=False).delete()
            # Clear PROTECT user references on surviving system categories before deleting other users
            MaterialCategory.objects.filter(is_system=True).update(created_by=None, cancelled_by=None)
            deleted["other_users"], _ = User.objects.exclude(pk=request.user.pk).delete()

        if switch_to_real:
            sys_settings.is_test_mode = False
            sys_settings.save(update_fields=["is_test_mode", "updated_at"])

        def _notify_reset():
            from apps.realtime.broadcast import invalidate_dashboard_cache

            invalidate_dashboard_cache()
            channel_layer = get_channel_layer()
            if channel_layer is None:
                return
            try:
                async_to_sync(channel_layer.group_send)(
                    "dashboard_all",
                    {"type": "dashboard.event", "payload": {"event_type": "SYSTEM_RESET"}},
                )
            except Exception:
                pass

        transaction.on_commit(_notify_reset)

        return Response(
            {
                "detail": (
                    "Barcha test ma'lumotlari tozalandi va tizim Real ish rejimiga o'tkazildi!"
                    if switch_to_real
                    else "Test ma'lumotlari muvaffaqiyatli tozalandi!"
                ),
                "scope": scope,
                "is_test_mode": sys_settings.is_test_mode,
                "deleted": deleted,
            },
            status=status.HTTP_200_OK,
        )


class LoadDemoDataView(APIView):
    """Superadmin-only helper to load sample demo data while in Test Mode."""

    permission_classes = [IsSuperAdmin]

    def post(self, request):
        sys_settings = SystemSettings.get_solo()
        if not sys_settings.is_test_mode:
            return Response(
                {"detail": "Demo ma'lumot faqat 'Sinov (Test) rejimi'da yuklanishi mumkin."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if MaterialIncome.objects.exists():
            return Response(
                {"detail": "Bazadagi mavjud test yozuvlarni avval tozalang, so'ngra namuna (demo) yuklang."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        call_command("seed_data", random_passwords=not settings.DEBUG)
        return Response(
            {"detail": "Namuna (demo) ma'lumotlar sinov uchun yuklandi!"},
            status=status.HTTP_200_OK,
        )


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.prefetch_related("assigned_projects").all()
    serializer_class = UserSerializer
    permission_classes = [IsSuperAdmin]
    search_fields = ["username", "full_name", "phone"]
    filterset_fields = ["role", "is_active"]

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        if user.pk == request.user.pk:
            return Response(
                {"detail": "O'z hisobingizni faolsizlantira olmaysiz."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user.is_active = False
        user.save(update_fields=["is_active"])
        revoke_user_refresh_tokens(user)
        return Response({"detail": "Foydalanuvchi faolsizlantirildi."})
