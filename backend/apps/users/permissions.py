from django.db.models import Q, QuerySet
from rest_framework.permissions import BasePermission, SAFE_METHODS
from apps.users.models import UserRole


def get_allowed_project_ids(user) -> list[int] | None:
    """Returns None for unrestricted roles, or list of assigned project IDs for PROJECT_MANAGER."""
    if not user or not user.is_authenticated:
        return []
    if user.role == UserRole.PROJECT_MANAGER:
        return list(user.assigned_projects.values_list("id", flat=True))
    return None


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


class IsOperatorOrSuperAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in (UserRole.SUPERADMIN, UserRole.OPERATOR)
        )


class CanExportReports(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role
            in (
                UserRole.SUPERADMIN,
                UserRole.DIRECTOR,
                UserRole.ACCOUNTANT,
                UserRole.PROJECT_MANAGER,
                UserRole.OPERATOR,
            )
        )


class TransactionalRecordPermission(BasePermission):
    """
    Append-only + cancel/revert RBAC:
    - Physical DELETE is forbidden for ALL roles.
    - PUT/PATCH is forbidden on financial/warehouse records (must cancel & re-enter).
    - POST (create / cancel) is allowed only for SUPERADMIN and OPERATOR.
    - GET/HEAD/OPTIONS is allowed for all authenticated roles (queryset is scoped per role).
    """

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method == "DELETE" or request.method in ("PUT", "PATCH"):
            return False
        if request.method in SAFE_METHODS:
            return True
        if request.method == "POST":
            return request.user.role in (UserRole.SUPERADMIN, UserRole.OPERATOR)
        return False


class CatalogPermission(BasePermission):
    """Suppliers, Materials, Categories: read for all authenticated, write for SUPERADMIN (and OPERATOR for Suppliers)."""

    allow_operator_create = False

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method == "DELETE":
            return False
        if request.method in SAFE_METHODS:
            return True
        if request.user.role == UserRole.SUPERADMIN:
            return True
        if self.allow_operator_create and request.method == "POST" and request.user.role == UserRole.OPERATOR:
            return True
        return False


class SupplierPermission(CatalogPermission):
    allow_operator_create = True
