from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from apps.projects.models import ConstructionProject
from apps.users.models import SystemSettings, User


def revoke_user_refresh_tokens(user: User) -> None:
    """Blacklist all active (unexpired, non-blacklisted) refresh tokens for a user."""
    tokens = OutstandingToken.objects.filter(
        user=user, expires_at__gt=timezone.now(), blacklistedtoken__isnull=True
    )
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=t) for t in tokens], ignore_conflicts=True
    )


class UserSerializer(serializers.ModelSerializer):
    assigned_projects = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=ConstructionProject.objects.all(),
        required=False,
    )
    password = serializers.CharField(write_only=True, required=False, min_length=8)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "full_name",
            "phone",
            "role",
            "is_active",
            "assigned_projects",
            "password",
        ]

    def create(self, validated_data):
        assigned = validated_data.pop("assigned_projects", [])
        password = validated_data.pop("password", None)
        if not password:
            raise serializers.ValidationError({"password": "Yangi foydalanuvchi uchun parol majburiy."})
        user = User(**validated_data)
        validate_password(password, user=user)
        user.set_password(password)
        user.save()
        if assigned:
            user.assigned_projects.set(assigned)
        return user

    def update(self, instance, validated_data):
        req = self.context.get("request")
        if req and req.user.pk == instance.pk:
            if validated_data.get("is_active") is False:
                raise serializers.ValidationError({"is_active": "O'z hisobingizni faolsizlantira olmaysiz."})
            if "role" in validated_data and validated_data["role"] != instance.role:
                raise serializers.ValidationError({"role": "O'z rolingizni o'zgartira olmaysiz."})
        assigned = validated_data.pop("assigned_projects", None)
        password = validated_data.pop("password", None)
        deactivated = validated_data.get("is_active") is False and instance.is_active
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        if password:
            validate_password(password, user=instance)
            instance.set_password(password)
        instance.save()
        if password or deactivated:
            revoke_user_refresh_tokens(instance)
        if assigned is not None:
            instance.assigned_projects.set(assigned)
        return instance


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["role"] = user.role
        token["full_name"] = user.full_name or user.username
        return token

    def validate(self, attrs):
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user).data
        return data


class ProfileSerializer(serializers.ModelSerializer):
    """Self-service profile editor — only full_name and phone are writable."""

    class Meta:
        model = User
        fields = ["id", "username", "full_name", "phone", "role", "is_active", "assigned_projects"]
        read_only_fields = ["id", "username", "role", "is_active", "assigned_projects"]


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_old_password(self, value):
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Joriy parol noto'g'ri.")
        return value

    def validate_new_password(self, value):
        validate_password(value, self.context["request"].user)
        return value


class SystemSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemSettings
        fields = [
            "company_name",
            "company_subtitle",
            "company_phone",
            "company_address",
            "company_inn",
            "default_usd_rate",
            "default_currency",
            "low_stock_alerts_enabled",
            "allow_operator_cancel",
            "allow_operator_edit",
            "period_lock_date",
            "is_test_mode",
            "updated_at",
        ]
        read_only_fields = ["updated_at"]


class ResetTestDataSerializer(serializers.Serializer):
    scope = serializers.ChoiceField(choices=["transactions_only", "full_clean"], default="transactions_only")
    current_password = serializers.CharField(write_only=True)
    confirm_text = serializers.CharField(write_only=True)
    switch_to_real_mode = serializers.BooleanField(default=True)

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Joriy parol noto'g'ri.")
        return value

    def validate_confirm_text(self, value):
        if (value or "").strip().upper() != "TOZALASH":
            raise serializers.ValidationError("Tasdiqlash uchun aynan TOZALASH so'zini kiriting.")
        return value
