from rest_framework import serializers, viewsets
from rest_framework.permissions import IsAuthenticated
from apps.realtime.models import AuditLog
from apps.users.models import UserRole


class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    user_role = serializers.CharField(source="user.role", read_only=True, default="")
    project_name = serializers.CharField(source="project.name", read_only=True, default="")

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "user_name",
            "user_role",
            "project",
            "project_name",
            "action",
            "model_name",
            "object_id",
            "summary",
            "timestamp",
        ]

    def get_user_name(self, obj):
        if not obj.user:
            return "Tizim"
        return obj.user.full_name or obj.user.username


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = AuditLogSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ["project", "action", "model_name"]

    def get_queryset(self):
        qs = AuditLog.objects.select_related("user", "project").all()
        user = self.request.user
        if user.role == UserRole.PROJECT_MANAGER:
            qs = qs.filter(project_id__in=user.assigned_projects.values_list("id", flat=True))
        elif user.role == UserRole.OPERATOR:
            qs = qs.filter(user=user)
        return qs
