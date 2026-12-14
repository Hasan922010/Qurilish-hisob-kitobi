import os
import secrets

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.finance.models import Brigade, ExpenseType
from apps.users.models import SystemSettings, User, UserRole
from apps.warehouse.models import MaterialCategory

BASE_CATEGORIES = [
    ("BETON", "Beton", "kub", "", 1),
    ("TEMIR", "Temir / Armatura", "tonna", "", 2),
    ("PLITA", "Plita", "dona", "", 3),
    ("GISHT", "G'isht", "dona", "moshin", 4),
    ("SEMENT", "Sement", "tonna", "xalta", 5),
    ("QUM", "Qum", "moshin", "kub", 6),
    ("TAXTA", "Taxta", "dona", "m³", 7),
    ("APALAFKA", "Apalafka (Opalubka)", "soni", "komplekt", 8),
    ("QOSHIMCHA_MAT", "Qo'shimcha materiallar (1)", "dona", "", 9),
    ("QOSHIMCHA_MAT_2", "Qo'shimcha materiallar (2)", "dona", "", 10),
    ("QURILISH_MAX", "Qurilish mahsulotlari", "dona", "", 11),
    ("FOOD", "Oziq-ovqat", "kg", "dona", 12),
]


class Command(BaseCommand):
    help = (
        "Ishlab chiqarish (real loyiha) uchun toza bazani tayyorlaydi: "
        "asosiy material kategoriyalari va yagona Superadmin yaratadi (demo ma'lumotlarsiz)."
    )

    def add_arguments(self, parser):
        parser.add_argument("--username", default=os.getenv("INITIAL_ADMIN_USERNAME", "admin"))
        parser.add_argument("--full-name", default=os.getenv("INITIAL_ADMIN_FULL_NAME", "Bosh Administrator"))
        parser.add_argument("--password", default=os.getenv("INITIAL_ADMIN_PASSWORD", ""))
        parser.add_argument("--test-mode", action="store_true", default=False)
        parser.add_argument("--with-standards", action="store_true", default=False)

    @transaction.atomic
    def handle(self, *args, **options):
        created_cats = 0
        for code, name, unit_label, sec_label, order in BASE_CATEGORIES:
            _, created = MaterialCategory.objects.get_or_create(
                code=code,
                defaults={
                    "name": name,
                    "unit_label": unit_label,
                    "secondary_unit_label": sec_label,
                    "display_order": order,
                    "is_system": True,
                },
            )
            if created:
                created_cats += 1

        ExpenseType.objects.get_or_create(
            code="OPENING_EXPENSE",
            defaults={
                "name": "Ostatka (Boshlang'ich xarajat)",
                "display_order": 0,
                "is_system": True,
            },
        )
        active_brigades = Brigade.objects.filter(is_cancelled=False).count()
        idx = 1
        while active_brigades < 10 and idx <= 20:
            name = f"{idx}-Ustalar brigadasi"
            if not Brigade.objects.filter(name=name).exists():
                Brigade.objects.create(name=name, specialty=f"Usta {idx}")
                active_brigades += 1
            idx += 1

        sys_settings, created_settings = SystemSettings.objects.get_or_create(
            pk=1,
            defaults={"is_test_mode": bool(options["test_mode"] or settings.DEBUG)},
        )
        if not created_settings and options["test_mode"]:
            sys_settings.is_test_mode = True
            sys_settings.save(update_fields=["is_test_mode", "updated_at"])

        if not User.objects.filter(role=UserRole.SUPERADMIN, is_active=True).exists():
            username = options["username"].strip() or "admin"
            full_name = options["full_name"].strip() or "Bosh Administrator"
            raw_password = options["password"].strip()
            generated = False
            if not raw_password:
                raw_password = secrets.token_urlsafe(12)
                generated = True

            user, _ = User.objects.get_or_create(
                username=username,
                defaults={
                    "full_name": full_name,
                    "role": UserRole.SUPERADMIN,
                    "is_staff": True,
                    "is_superuser": True,
                    "is_active": True,
                },
            )
            user.role = UserRole.SUPERADMIN
            user.is_staff = True
            user.is_superuser = True
            user.is_active = True
            user.set_password(raw_password)
            user.save()

            self.stdout.write(
                self.style.SUCCESS(
                    f"Real baza tayyor: {created_cats} ta kategoriya qo'shildi, Superadmin yaratildi."
                )
            )
            if generated:
                self.stdout.write(
                    self.style.WARNING(
                        f"Dastlabki Superadmin login: {username} | Vaqtinchalik parol: {raw_password}\n"
                        f"Parolni o'zgartirish: python manage.py changepassword {username}"
                    )
                )
        else:
            self.stdout.write(
                self.style.SUCCESS(
                    f"Ishlab chiqarish bazasi tayyor ({created_cats} ta yangi kategoriya, Superadmin mavjud)."
                )
            )

        if options["with_standards"]:
            from apps.warehouse.calculator import seed_standard_materials

            created_mats, total_mats = seed_standard_materials()
            self.stdout.write(
                self.style.SUCCESS(
                    f"Standart materiallar bazasi yuklandi ({created_mats} ta yangi, jami {total_mats} ta)."
                )
            )
