from django.db.models import Q, QuerySet
from rest_framework.permissions import BasePermission, SAFE_METHODS
from apps.users.models import UserRole


def scope_queryset(qs: QuerySet, user, project_field: str = "project", operator_own_only: bool = True) -> QuerySet:
    if not user or not user.is_authenticated:
        return qs.none()
    if user.role == UserRole.PROJECT_MANAGER:
        allowed_ids = list(user.assigned_projects.values_list("id", flat=True))
        if project_field == "transfer":
            return qs.filter(Q(from_project_id__in=allowed_ids) | Q(to_project_id__in=allowed_ids))
        if project_field == "self":
            return qs.filter(id__in=allowed_ids)
        return qs.filter(**{f"{project_field}_id__in": allowed_ids})
    if user.role == UserRole.OPERATOR and operator_own_only:
        return qs.filter(created_by=user)
    return qs


class IsSuperAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == UserRole.SUPERADMIN)


class TransactionalRecordPermission(BasePermission):
    """Append-only + cancel/revert for OPERATOR (plus own edit when enabled); full CRUD for SUPERADMIN."""

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method == "DELETE":
            return request.user.role == UserRole.SUPERADMIN
        if request.method in ("PUT", "PATCH"):
            if request.user.role == UserRole.SUPERADMIN:
                return True
            if request.user.role == UserRole.OPERATOR:
                from apps.users.models import SystemSettings

                return bool(SystemSettings.get_solo().allow_operator_edit)
            return False
        if request.method in SAFE_METHODS:
            return True
        if request.method == "POST":
            return request.user.role in (UserRole.SUPERADMIN, UserRole.OPERATOR)
        return False

    def has_object_permission(self, request, view, obj):
        if request.method in ("PUT", "PATCH") and request.user.role == UserRole.OPERATOR:
            return getattr(obj, "created_by_id", None) == request.user.id
        return True


class CatalogPermission(BasePermission):
    """Suppliers, Materials, Categories: read for all authenticated, full CRUD for SUPERADMIN."""

    allow_operator_create = False
    allow_operator_update = False

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in SAFE_METHODS:
            return True
        if request.user.role == UserRole.SUPERADMIN:
            return True
        if request.user.role == UserRole.OPERATOR:
            if self.allow_operator_create and request.method == "POST":
                return True
            if self.allow_operator_update and request.method in ("PUT", "PATCH"):
                return True
        return False


class SupplierPermission(CatalogPermission):
    allow_operator_create = True


class MaterialPermission(CatalogPermission):
    allow_operator_create = True


class BrigadePermission(CatalogPermission):
    allow_operator_create = True
    allow_operator_update = True

    def has_object_permission(self, request, view, obj):
        if request.method in ("PUT", "PATCH") and request.user.role == UserRole.OPERATOR:
            owner_id = getattr(obj, "created_by_id", None)
            if owner_id == request.user.id:
                return True
            if owner_id is not None:
                return False
            # Shared seeded template (`created_by=None`): block edits once another user has active payrolls on it
            from django.db.models import Q
            from apps.finance.models import WorkerPayroll

            return not (
                WorkerPayroll.objects.filter(brigade=obj, is_cancelled=False)
                .exclude(Q(created_by_id=request.user.id) | Q(created_by__isnull=True))
                .exists()
            )
        return True
