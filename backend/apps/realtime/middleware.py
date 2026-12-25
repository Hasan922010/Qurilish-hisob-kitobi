from urllib.parse import parse_qs
from channels.db import database_sync_to_async
from channels.middleware import BaseMiddleware
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache

User = get_user_model()


@database_sync_to_async
def _consume_ws_ticket(ticket: str):
    key = f"ws_ticket:{ticket}"
    used_key = f"ws_ticket_used:{ticket}"
    if not ticket or not cache.add(used_key, 1, timeout=25):
        return AnonymousUser()
    user_id = cache.get(key)
    if not user_id:
        return AnonymousUser()
    cache.delete(key)
    return User.objects.filter(pk=user_id, is_active=True).first() or AnonymousUser()


class JWTAuthMiddleware(BaseMiddleware):
    """Authenticates WebSocket connections via a short-lived single-use ?ticket=<opaque>."""

    async def __call__(self, scope, receive, send):
        qs = parse_qs(scope.get("query_string", b"").decode("utf-8", errors="ignore"))
        ticket_list = qs.get("ticket")
        if ticket_list:
            scope["user"] = await _consume_ws_ticket(ticket_list[0])
        else:
            scope["user"] = AnonymousUser()
        return await super().__call__(scope, receive, send)
