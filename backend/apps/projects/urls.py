from django.urls import include, path
from rest_framework.routers import DefaultRouter
from apps.projects.views import ConstructionProjectViewSet

router = DefaultRouter()
router.register("", ConstructionProjectViewSet, basename="project")

urlpatterns = [
    path("", include(router.urls)),
]
