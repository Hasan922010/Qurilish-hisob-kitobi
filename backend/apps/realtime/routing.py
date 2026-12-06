from django.urls import re_path
from apps.realtime.consumers import DashboardConsumer

websocket_urlpatterns = [
    re_path(r"^ws/dashboard/$", DashboardConsumer.as_asgi()),
    re_path(r"^ws/projects/(?P<project_id>\d+)/$", DashboardConsumer.as_asgi()),
]
