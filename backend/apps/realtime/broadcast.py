import logging
import time
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.core.cache import cache
from django.db import transaction
from apps.realtime.models import AuditLog
from apps.users.models import UserRole

logger = logging.getLogger(__name__)


def invalidate_dashboard_cache() -> None:
    """Bump dashboard cache version so cached aggregates refresh immediately after any mutation."""
    cache.set("dash_ver", str(int(time.time() * 1_000_000)), timeout=None)

# Process-local circuit breaker: stops stalled Redis broadcasts from slowing HTTP saves
_BREAKER_THRESHOLD = 3
_BREAKER_COOLDOWN_SEC = 30.0
_breaker_failures = 0
_breaker_open_until = 0.0


def _reset_breaker():
    global _breaker_failures, _breaker_open_until
    _breaker_failures = 0
    _breaker_open_until = 0.0


def serialize_audit_log(log: AuditLog) -> dict:
    return {
        "id": log.id,
        "user_name": (log.user.full_name or log.user.username) if log.user else "Tizim",
        "user_role": log.user.role if log.user else "",
        "project_id": log.project_id,
        "project_name": log.project.name if log.project else "",
        "action": log.action,
        "model_name": log.model_name,
        "object_id": log.object_id,
        "summary": log.summary,
        "timestamp": log.timestamp.isoformat(),
    }


def record_audit_and_broadcast(
    *,
    user,
    action: str,
    model_name: str,
    object_id: int,
    project,
    summary: str,
    event_type: str = "NEW_TRANSACTION",
    extra_project_ids: list[int] | None = None,
    low_stock_alert: dict | None = None,
) -> AuditLog:
    log = AuditLog.objects.create(
        user=user,
        project=project,
        action=action,
        model_name=model_name,
        object_id=object_id,
        summary=summary,
    )
    feed_item = serialize_audit_log(log)
    project_ids = set()
    if project is not None:
        project_ids.add(project.id)
    if extra_project_ids:
        project_ids.update(extra_project_ids)
    operator_group = f"operator_{user.id}" if (user and user.role == UserRole.OPERATOR) else None

    def _push():
        global _breaker_failures, _breaker_open_until
        invalidate_dashboard_cache()
        now = time.monotonic()
        if now < _breaker_open_until:
            return
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        try:
            groups = ["dashboard_all"] + [f"project_{pid}" for pid in project_ids]
            if operator_group:
                groups.append(operator_group)

            payload = {
                "event_type": event_type,
                "project_id": project.id if project else None,
                "feed_item": feed_item,
            }
            for grp in groups:
                async_to_sync(channel_layer.group_send)(
                    grp, {"type": "dashboard.event", "payload": payload}
                )

            if low_stock_alert:
                from apps.users.models import SystemSettings

                if SystemSettings.get_solo().low_stock_alerts_enabled:
                    alert_payload = {
                        "event_type": "LOW_STOCK_ALERT",
                        "project_id": low_stock_alert.get("project_id"),
                        "alert": low_stock_alert,
                        "feed_item": feed_item,
                    }
                    alert_groups = ["dashboard_all"]
                    if low_stock_alert.get("project_id"):
                        alert_groups.append(f"project_{low_stock_alert['project_id']}")
                    if operator_group:
                        alert_groups.append(operator_group)
                    for grp in alert_groups:
                        async_to_sync(channel_layer.group_send)(
                            grp, {"type": "dashboard.event", "payload": alert_payload}
                        )
            _reset_breaker()
        except Exception as exc:
            _breaker_failures += 1
            if _breaker_failures >= _BREAKER_THRESHOLD:
                _breaker_open_until = now + _BREAKER_COOLDOWN_SEC
                logger.error("Redis broadcast circuit breaker tripped for %.0fs: %s", _BREAKER_COOLDOWN_SEC, exc)
            else:
                logger.warning("WebSocket broadcast skipped (%d/%d): %s", _breaker_failures, _BREAKER_THRESHOLD, exc)

    transaction.on_commit(_push)
    return log
