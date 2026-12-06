from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from apps.users.models import UserRole


@database_sync_to_async
def _get_assigned_project_ids(user) -> list[int]:
    return list(user.assigned_projects.values_list("id", flat=True))


class DashboardConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        user = self.scope.get("user")
        if not user or not user.is_authenticated:
            await self.close(code=4001)
            return

        self.groups_joined: list[str] = []
        project_id = self.scope["url_route"]["kwargs"].get("project_id")

        if user.role == UserRole.OPERATOR:
            self.groups_joined.append(f"operator_{user.id}")
        elif user.role == UserRole.PROJECT_MANAGER:
            assigned_ids = await _get_assigned_project_ids(user)
            if project_id is not None:
                if int(project_id) not in assigned_ids:
                    await self.close(code=4003)
                    return
                self.groups_joined.append(f"project_{int(project_id)}")
            else:
                for pid in assigned_ids:
                    self.groups_joined.append(f"project_{pid}")
        else:
            if project_id is not None:
                self.groups_joined.append(f"project_{int(project_id)}")
            else:
                self.groups_joined.append("dashboard_all")

        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)

        await self.accept()
        await self.send_json({"event_type": "CONNECTED", "groups": self.groups_joined})

    async def disconnect(self, close_code):
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def dashboard_event(self, event):
        await self.send_json(event["payload"])
