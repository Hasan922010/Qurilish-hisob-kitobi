from django.apps import AppConfig


class RealtimeConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.realtime"

    def ready(self):
        from apps.realtime.signals import connect_cache_invalidation_signals

        connect_cache_invalidation_signals()
