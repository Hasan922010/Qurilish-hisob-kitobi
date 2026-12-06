from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from apps.projects.models import ConstructionProject
from apps.users.models import User


class UserSerializer(serializers.ModelSerializer):
    assigned_projects = serializers.PrimaryKeyRelatedField(
        many=True,
        queryset=ConstructionProject.objects.all(),
        required=False,
    )
    password = serializers.CharField(write_only=True, required=False, min_length=6)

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
        user.set_password(password)
        user.save()
        if assigned:
            user.assigned_projects.set(assigned)
        return user

    def update(self, instance, validated_data):
        assigned = validated_data.pop("assigned_projects", None)
        password = validated_data.pop("password", None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        if password:
            instance.set_password(password)
        instance.save()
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
