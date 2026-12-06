import logging
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from apps.realtime.models import AuditLog
from apps.users.models import UserRole

logger = logging.getLogger(__name__)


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
        except Exception as exc:
            logger.warning("WebSocket broadcast skipped: %s", exc)

    transaction.on_commit(_push)
    return log
