import logging
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from apps.realtime.models import AuditAction, AuditLog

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

    def _push():
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        try:
            from apps.finance.services import get_dashboard_cards

            all_cards = get_dashboard_cards(project_ids=None)
            payload_all = {
                "event_type": event_type,
                "project_id": project.id if project else None,
                "updated_cards": all_cards,
                "feed_item": feed_item,
            }
            async_to_sync(channel_layer.group_send)(
                "dashboard_all",
                {"type": "dashboard.event", "payload": payload_all},
            )
            for pid in project_ids:
                proj_cards = get_dashboard_cards(project_ids=[pid])
                payload_proj = {
                    "event_type": event_type,
                    "project_id": pid,
                    "updated_cards": proj_cards,
                    "feed_item": feed_item,
                }
                async_to_sync(channel_layer.group_send)(
                    f"project_{pid}",
                    {"type": "dashboard.event", "payload": payload_proj},
                )
            if low_stock_alert:
                alert_payload = {
                    "event_type": "LOW_STOCK_ALERT",
                    "project_id": low_stock_alert.get("project_id"),
                    "alert": low_stock_alert,
                    "feed_item": feed_item,
                }
                async_to_sync(channel_layer.group_send)(
                    "dashboard_all",
                    {"type": "dashboard.event", "payload": alert_payload},
                )
                if low_stock_alert.get("project_id"):
                    async_to_sync(channel_layer.group_send)(
                        f"project_{low_stock_alert['project_id']}",
                        {"type": "dashboard.event", "payload": alert_payload},
                    )
        except Exception as exc:
            logger.warning("WebSocket broadcast skipped: %s", exc)

    transaction.on_commit(_push)
    return log
