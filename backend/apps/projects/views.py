from rest_framework import viewsets
from apps.projects.models import ConstructionProject
from apps.projects.serializers import ConstructionProjectSerializer
from apps.users.permissions import CatalogPermission, scope_queryset


class ConstructionProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ConstructionProjectSerializer
    permission_classes = [CatalogPermission]
    filterset_fields = ["status"]
    search_fields = ["name", "code", "address"]

    def get_queryset(self):
        qs = ConstructionProject.objects.filter(is_cancelled=False)
        return scope_queryset(qs, self.request.user, project_field="self", operator_own_only=False)

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)
