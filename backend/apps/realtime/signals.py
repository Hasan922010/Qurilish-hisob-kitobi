from django.db import transaction
from django.db.models.signals import post_delete, post_save
from apps.realtime.broadcast import invalidate_dashboard_cache

_TRACKED_CATALOG_MODELS = (
    "warehouse.MaterialCategory",
    "warehouse.Material",
    "finance.Brigade",
    "finance.ExpenseType",
    "projects.ConstructionProject",
)


def _schedule_dashboard_cache_invalidation(sender, **kwargs):
    transaction.on_commit(invalidate_dashboard_cache)


def connect_cache_invalidation_signals() -> None:
    """Invalidate cached dashboard aggregates after any tracked catalog commit."""
    for model_label in _TRACKED_CATALOG_MODELS:
        post_save.connect(
            _schedule_dashboard_cache_invalidation,
            sender=model_label,
            dispatch_uid=f"dash_cache_save_{model_label}",
        )
        post_delete.connect(
            _schedule_dashboard_cache_invalidation,
            sender=model_label,
            dispatch_uid=f"dash_cache_delete_{model_label}",
        )
