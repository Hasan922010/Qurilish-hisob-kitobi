from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.users.views import LoginView, LogoutView, MeView, RefreshView, UserViewSet, WsTicketView

router = DefaultRouter()
router.register("users", UserViewSet, basename="user")

urlpatterns = [
    path("login/", LoginView.as_view(), name="token_obtain_pair"),
    path("refresh/", RefreshView.as_view(), name="token_refresh"),
    path("logout/", LogoutView.as_view(), name="auth_logout"),
    path("ws-ticket/", WsTicketView.as_view(), name="ws_ticket"),
    path("me/", MeView.as_view(), name="auth_me"),
    path("", include(router.urls)),
]
