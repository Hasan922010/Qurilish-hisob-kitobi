from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.users.views import (
    ChangePasswordView,
    LoadDemoDataView,
    LoginView,
    LogoutView,
    MeView,
    RefreshView,
    ResetTestDataView,
    SystemSettingsView,
    UserViewSet,
    WsTicketView,
)

router = DefaultRouter()
router.register("users", UserViewSet, basename="user")

urlpatterns = [
    path("login/", LoginView.as_view(), name="token_obtain_pair"),
    path("refresh/", RefreshView.as_view(), name="token_refresh"),
    path("logout/", LogoutView.as_view(), name="auth_logout"),
    path("ws-ticket/", WsTicketView.as_view(), name="ws_ticket"),
    path("me/", MeView.as_view(), name="auth_me"),
    path("change-password/", ChangePasswordView.as_view(), name="auth_change_password"),
    path("settings/", SystemSettingsView.as_view(), name="system_settings"),
    path("settings/reset-data/", ResetTestDataView.as_view(), name="system_reset_data"),
    path("settings/load-demo/", LoadDemoDataView.as_view(), name="system_load_demo"),
    path("", include(router.urls)),
]
