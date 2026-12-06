from rest_framework import serializers
from apps.projects.models import ConstructionProject


class ConstructionProjectSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = ConstructionProject
        fields = [
            "id",
            "name",
            "code",
            "address",
            "floors_count",
            "blocks_count",
            "start_date",
            "planned_end_date",
            "budget_limit",
            "status",
            "status_display",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]
