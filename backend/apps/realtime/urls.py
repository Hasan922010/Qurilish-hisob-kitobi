from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.realtime.views import AuditLogViewSet

router = DefaultRouter()
router.register("feed", AuditLogViewSet, basename="audit-feed")

urlpatterns = [
    path("", include(router.urls)),
]
