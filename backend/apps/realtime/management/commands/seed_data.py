from datetime import timedelta
from decimal import Decimal
import random
import secrets

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.base import Currency, PaymentMethod
from apps.finance.models import ExpenseCategory, HousePurchase, RevenueSourceType
from apps.finance.services import (
    create_apartment_allowance,
    create_house_purchase,
    create_house_purchase_payment,
    create_project_expense,
    create_project_revenue,
    create_supplier_payment,
    create_worker_payroll,
)
from apps.projects.models import ConstructionProject, ProjectStatus
from apps.users.models import User, UserRole
from apps.warehouse.models import Material, MaterialCategory, MaterialIncome, Supplier
from apps.warehouse.services import (
    create_material_expense,
    create_material_income,
    create_material_transfer,
)

CATEGORIES = [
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
]

MATERIALS = [
    ("BETON", "Beton M350", "kub", "", Decimal("30.00"), Decimal("0.000000"), "B25 / M350, tayyor beton", Decimal("0.000")),
    ("BETON", "Beton M400", "kub", "", Decimal("20.00"), Decimal("0.000000"), "B30 / M400, mustahkam beton", Decimal("0.000")),
    ("TEMIR", "Armatura A500C d16", "tonna", "metr", Decimal("5.00"), Decimal("633.000000"), "D16 mm, A500C, 12m xlyst", Decimal("12.000")),
    ("TEMIR", "Armatura A500C d12", "tonna", "metr", Decimal("5.00"), Decimal("1126.000000"), "D12 mm, A500C, 12m xlyst", Decimal("12.000")),
    ("PLITA", "Perekritiye plita PK 60-12", "dona", "m²", Decimal("10.00"), Decimal("7.200000"), "6000x1200x220 mm", Decimal("6.000")),
    ("PLITA", "Perekritiye plita PK 48-15", "dona", "m²", Decimal("10.00"), Decimal("7.200000"), "4800x1500x220 mm", Decimal("4.800")),
    ("GISHT", "Pishgan g'isht M150", "dona", "kub", Decimal("5000.00"), Decimal("0.001950"), "250x120x65 mm, M150", Decimal("0.000")),
    ("SEMENT", "Portlandsment M500 (50kg)", "tonna", "xalta", Decimal("10.00"), Decimal("20.000000"), "M500, 50 kg qop", Decimal("0.000")),
    ("SEMENT", "Sement M400 (qop)", "qop", "tonna", Decimal("100.00"), Decimal("0.050000"), "M400, 1 qop = 50 kg (0.05 t)", Decimal("0.000")),
    ("QUM", "Daryo qumi (yuvilgan)", "moshin", "kub", Decimal("5.00"), Decimal("12.000000"), "1 samosval = 12 kub", Decimal("0.000")),
    ("TAXTA", "Qarag'ay taxta 50x150x6000", "dona", "kub", Decimal("40.00"), Decimal("0.045000"), "50x150x6000 mm, 1-nav", Decimal("6.000")),
    ("APALAFKA", "Apalafka (Opalubka) to'plam", "soni", "komplekt", Decimal("10.00"), Decimal("1.000000"), "Qolip to'plami", Decimal("0.000")),
    ("QOSHIMCHA_MAT", "Gidroizolyatsiya rulon", "dona", "m²", Decimal("15.00"), Decimal("10.000000"), "1 rulon = 10 m²", Decimal("0.000")),
    ("QOSHIMCHA_MAT_2", "Bazalt issiqlik izolyatsiyasi", "dona", "kub", Decimal("20.00"), Decimal("0.288000"), "100x600x1200 mm (4 dona/pak)", Decimal("0.000")),
    ("QURILISH_MAX", "Bog'lovchi sim, mix va elektrod", "dona", "kg", Decimal("25.00"), Decimal("5.000000"), "5 kg o'ram", Decimal("0.000")),
]


class Command(BaseCommand):
    help = "QurilishERP uchun boshlang'ich loyihalar, materiallar, 30 kunlik operatsiyalar va test foydalanuvchilarni yuklaydi."

    def add_arguments(self, parser):
        parser.add_argument(
            "--random-passwords",
            action="store_true",
            help="Use random passwords instead of fixed demo passwords for generated sample accounts.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        today = timezone.localdate()

        # 1. Projects
        projects_spec = [
            ("CHILONZOR-12", "Chilonzor Residence (12 qavat)", "Toshkent sh., Chilonzor tumani, 19-kvartal", 12, 3, Decimal("45000000000.00")),
            ("YUNUSOBOD-16", "Yunusobod Towers (16 qavat)", "Toshkent sh., Yunusobod tumani, 11-mavze", 16, 2, Decimal("62000000000.00")),
            ("SERGELI-9", "Sergeli Yangi Hayot (9 qavat)", "Toshkent sh., Sergeli tumani, 6A-hudud", 9, 4, Decimal("32000000000.00")),
        ]
        projects = []
        for code, name, addr, floors, blocks, budget in projects_spec:
            proj, _ = ConstructionProject.objects.get_or_create(
                code=code,
                defaults={
                    "name": name,
                    "address": addr,
                    "floors_count": floors,
                    "blocks_count": blocks,
                    "start_date": today - timedelta(days=120),
                    "planned_end_date": today + timedelta(days=360),
                    "budget_limit": budget,
                    "status": ProjectStatus.ACTIVE,
                },
            )
            projects.append(proj)

        # 2. Demo users (all 5 roles)
        users_spec = [
            ("admin", "Admin123!", "Rustam Karimov (Superadmin)", UserRole.SUPERADMIN, "+998901000001", True, []),
            ("director", "Director123!", "Dilshod Xolmatov (Boshliq)", UserRole.DIRECTOR, "+998901000002", False, []),
            ("accountant", "Account123!", "Malika Tursunova (Bosh hisobchi)", UserRole.ACCOUNTANT, "+998901000003", False, []),
            ("operator", "Oper123!", "Jasur Alimov (Operator)", UserRole.OPERATOR, "+998901000004", False, []),
            ("prorab", "Prorab123!", "Sardor Qodirov (Prorab)", UserRole.PROJECT_MANAGER, "+998901000005", False, [projects[0]]),
        ]
        user_map = {}
        for username, pwd, full_name, role, phone, is_super, assigned in users_spec:
            user, created = User.objects.get_or_create(
                username=username,
                defaults={
                    "full_name": full_name,
                    "role": role,
                    "phone": phone,
                    "is_staff": is_super,
                    "is_superuser": is_super,
                },
            )
            if created:
                final_pwd = secrets.token_urlsafe(16) if options.get("random_passwords") else pwd
                user.set_password(final_pwd)
                user.save()
            if assigned:
                user.assigned_projects.set(assigned)
            user_map[username] = user

        operator = user_map["operator"]

        # 3. Categories & Materials
        cat_map = {}
        for code, name, unit_l, sec_l, order in CATEGORIES:
            cat, _ = MaterialCategory.objects.get_or_create(
                code=code,
                defaults={
                    "name": name,
                    "unit_label": unit_l,
                    "secondary_unit_label": sec_l,
                    "display_order": order,
                    "is_system": True,
                },
            )
            cat_map[code] = cat

        mat_map = {}
        for cat_code, name, unit, sec_unit, min_alert, per_unit, specs, std_len in MATERIALS:
            mat, _ = Material.objects.get_or_create(
                category=cat_map[cat_code],
                name=name,
                defaults={
                    "unit": unit,
                    "secondary_unit": sec_unit,
                    "secondary_per_unit": per_unit,
                    "specs": specs,
                    "standard_length_m": std_len,
                    "min_stock_alert": min_alert,
                },
            )
            update_fields = []
            if not mat.specs and per_unit > 0:
                mat.secondary_unit = sec_unit
                mat.secondary_per_unit = per_unit
                mat.specs = specs
                update_fields.extend(["secondary_unit", "secondary_per_unit", "specs"])
            if mat.standard_length_m == 0 and std_len > 0:
                mat.standard_length_m = std_len
                update_fields.append("standard_length_m")
            if update_fields:
                mat.save(update_fields=update_fields)
            mat_map[(cat_code, name)] = mat

        # 4. Suppliers
        suppliers_spec = [
            ("Toshkent Beton Zavodi MChJ", "+998712221100", "301234567", "Azizbek"),
            ("Bekobod Metallurgiya Savdo", "+998712223344", "302345678", "Sanjar"),
            ("Qizilqumsement Distribution", "+998712225566", "303456789", "Farrux"),
            ("Chinoz G'isht va Qum Bazasi", "+998901112233", "304567890", "Otabek"),
            ("Olmazor Yog'och & Qurilish", "+998901114455", "305678901", "Sherzod"),
        ]
        suppliers = []
        for name, phone, inn, contact in suppliers_spec:
            sup, _ = Supplier.objects.get_or_create(
                name=name,
                defaults={"phone": phone, "inn": inn, "contact_person": contact},
            )
            suppliers.append(sup)

        def _seed_housing_if_missing():
            if HousePurchase.objects.exists():
                return
            month_str = today.strftime("%Y-%m")
            prev_month_str = (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
            h1 = create_house_purchase(
                {
                    "project": projects[0],
                    "owner_name": "Rahimov Anvar",
                    "owner_phone": "+998 90 312 45 67",
                    "house_address": "Chilonzor 19-kvartal, 14-hovli",
                    "cadastral_number": "10:07:03:01:0042",
                    "agreed_price": Decimal("850000000.00"),
                    "currency": Currency.UZS,
                    "exchange_rate": Decimal("1.00"),
                    "paid_amount_uzs": Decimal("500000000.00"),
                    "payment_method": PaymentMethod.BANK_TRANSFER,
                    "date": today - timedelta(days=18),
                    "notes": "Snos shartnomasi #01, qolgan qismi kadastr topshirilganda",
                },
                operator,
            )
            create_house_purchase_payment(
                {
                    "house_purchase": h1,
                    "amount": Decimal("150000000.00"),
                    "currency": Currency.UZS,
                    "exchange_rate": Decimal("1.00"),
                    "payment_method": PaymentMethod.CASH,
                    "date": today - timedelta(days=4),
                    "notes": "2-bosqich bo'lib to'lash",
                },
                operator,
            )
            h2 = create_house_purchase(
                {
                    "project": projects[1],
                    "owner_name": "Sultonova Gulnora",
                    "owner_phone": "+998 93 511 22 88",
                    "house_address": "Yunusobod 11-mavze, 8-uy",
                    "cadastral_number": "10:09:05:02:0118",
                    "agreed_price": Decimal("620000000.00"),
                    "currency": Currency.UZS,
                    "exchange_rate": Decimal("1.00"),
                    "paid_amount_uzs": Decimal("620000000.00"),
                    "payment_method": PaymentMethod.BANK_TRANSFER,
                    "date": today - timedelta(days=12),
                    "notes": "To'liq hisob-kitob qilindi",
                },
                operator,
            )
            h3 = create_house_purchase(
                {
                    "project": projects[2],
                    "owner_name": "Mahmudov Otabek",
                    "owner_phone": "+998 97 704 19 30",
                    "house_address": "Sergeli 6A-hudud, 27-hovli",
                    "cadastral_number": "10:11:02:04:0089",
                    "agreed_price": Decimal("40000.00"),
                    "currency": Currency.USD,
                    "exchange_rate": Decimal("12850.00"),
                    "paid_amount_uzs": Decimal("300000000.00"),
                    "payment_method": PaymentMethod.CASH,
                    "date": today - timedelta(days=7),
                    "notes": "USD bo'yicha kelishilgan sotib olish",
                },
                operator,
            )
            allowances_spec = [
                (projects[0], h1, "Rahimov Anvar", "+998 90 312 45 67", prev_month_str, Decimal("6500000.00"), PaymentMethod.CASH, today - timedelta(days=25), "Oylik ijara puli"),
                (projects[0], h1, "Rahimov Anvar", "+998 90 312 45 67", month_str, Decimal("6500000.00"), PaymentMethod.CASH, today, "Joriy oy kvartira puli"),
                (projects[1], h2, "Sultonova Gulnora", "+998 93 511 22 88", month_str, Decimal("5500000.00"), PaymentMethod.BANK_TRANSFER, today - timedelta(days=2), "Karta orqali ijara puli"),
                (projects[2], h3, "Mahmudov Otabek", "+998 97 704 19 30", month_str, Decimal("5000000.00"), PaymentMethod.CASH, today - timedelta(days=1), "Kvartira ijara kompensatsiyasi"),
                (projects[0], None, "Yusupova Dilnoza", "+998 99 845 10 20", month_str, Decimal("4500000.00"), PaymentMethod.CASH, today, "Qo'shimcha oila kvartira puli"),
            ]
            for proj, hp, name, phone, period, amt, method, dt, note in allowances_spec:
                create_apartment_allowance(
                    {
                        "project": proj,
                        "house_purchase": hp,
                        "recipient_name": name,
                        "recipient_phone": phone,
                        "period_month": period,
                        "amount": amt,
                        "currency": Currency.UZS,
                        "exchange_rate": Decimal("1.00"),
                        "payment_method": method,
                        "date": dt,
                        "notes": note,
                    },
                    operator,
                )

        # Idempotency guard: if transactions already exist, skip creating duplicate 30-day dataset
        if MaterialIncome.objects.exists():
            _seed_housing_if_missing()
            self.stdout.write(self.style.SUCCESS("Seed ma'lumotlari allaqachon mavjud (idempotent o'tkazib yuborildi)."))
            return

        rng = random.Random(42)
        usd_rate = Decimal("12850.00")

        # 5. Revenues (Pul yig'imi: Apartment sales & Investors across 30 days)
        payers = [
            ("Abdullayev Jamshid", "A-blok, 5-qavat, 24-kv", RevenueSourceType.APARTMENT_SALE),
            ("Karimova Zilola", "B-blok, 8-qavat, 41-kv", RevenueSourceType.APARTMENT_SALE),
            ("Nazarov Bahrom", "A-blok, 3-qavat, 12-kv", RevenueSourceType.APARTMENT_SALE),
            ("Hamidov Shuxrat (Investor)", "Investor ulushi #1", RevenueSourceType.INVESTOR),
            ("Toshmatova Nodira", "C-blok, 6-qavat, 30-kv", RevenueSourceType.APARTMENT_SALE),
        ]
        for day_offset in range(28, -1, -4):
            d = today - timedelta(days=day_offset)
            for idx, proj in enumerate(projects):
                payer, apt, src = payers[(day_offset + idx) % len(payers)]
                is_usd = (day_offset + idx) % 3 == 0
                amount = Decimal("18000.00") if is_usd else Decimal("240000000.00")
                create_project_revenue(
                    {
                        "project": proj,
                        "source_type": src,
                        "payer_name": payer,
                        "apartment_info": apt,
                        "amount": amount,
                        "currency": Currency.USD if is_usd else Currency.UZS,
                        "exchange_rate": usd_rate if is_usd else Decimal("1.00"),
                        "payment_method": PaymentMethod.CASH if (idx % 2 == 0) else PaymentMethod.BANK_TRANSFER,
                        "date": d,
                        "notes": "Shartnoma bo'yicha to'lov",
                    },
                    operator,
                )

        # 6. Material Incomes across all 11 categories over 30 days
        sample_incomes = [
            ("BETON", "Beton M350", 0, Decimal("65.00"), None, "", Decimal("820000.00"), Currency.UZS, Decimal("0.70"), PaymentMethod.BANK_TRANSFER),
            ("TEMIR", "Armatura A500C d16", 1, Decimal("18.50"), None, "", Decimal("780.00"), Currency.USD, Decimal("0.65"), PaymentMethod.BANK_TRANSFER),
            ("PLITA", "Perekritiye plita PK 60-12", 0, Decimal("32.00"), None, "600x120", Decimal("1850000.00"), Currency.UZS, Decimal("0.75"), PaymentMethod.BANK_TRANSFER),
            ("PLITA", "Perekritiye plita PK 48-15", 0, Decimal("24.00"), None, "480x150", Decimal("1650000.00"), Currency.UZS, Decimal("0.60"), PaymentMethod.CASH),
            ("GISHT", "Pishgan g'isht M150", 3, Decimal("24000.00"), Decimal("6.00"), "", Decimal("1350.00"), Currency.UZS, Decimal("0.80"), PaymentMethod.CASH),
            ("SEMENT", "Portlandsment M500 (50kg)", 2, Decimal("35.00"), Decimal("700.00"), "", Decimal("1150000.00"), Currency.UZS, Decimal("0.70"), PaymentMethod.BANK_TRANSFER),
            ("QUM", "Daryo qumi (yuvilgan)", 3, Decimal("14.00"), Decimal("168.00"), "", Decimal("1600000.00"), Currency.UZS, Decimal("0.90"), PaymentMethod.CASH),
            ("TAXTA", "Qarag'ay taxta 50x150x6000", 4, Decimal("180.00"), Decimal("8.10"), "", Decimal("165000.00"), Currency.UZS, Decimal("0.75"), PaymentMethod.CASH),
            ("APALAFKA", "Apalafka (Opalubka) to'plam", 4, Decimal("45.00"), Decimal("3.00"), "", Decimal("950000.00"), Currency.UZS, Decimal("0.60"), PaymentMethod.BANK_TRANSFER),
            ("QOSHIMCHA_MAT", "Gidroizolyatsiya rulon", 4, Decimal("60.00"), None, "", Decimal("280000.00"), Currency.UZS, Decimal("0.80"), PaymentMethod.CASH),
            ("QOSHIMCHA_MAT_2", "Bazalt issiqlik izolyatsiyasi", 4, Decimal("90.00"), None, "", Decimal("210000.00"), Currency.UZS, Decimal("0.65"), PaymentMethod.BANK_TRANSFER),
            ("QURILISH_MAX", "Bog'lovchi sim, mix va elektrod", 4, Decimal("140.00"), None, "", Decimal("125000.00"), Currency.UZS, Decimal("0.85"), PaymentMethod.CASH),
        ]

        for p_idx, proj in enumerate(projects):
            for idx, (cat_code, m_name, sup_i, base_qty, base_sec, size_spec, price, curr, pay_ratio, method) in enumerate(sample_incomes):
                mat = mat_map[(cat_code, m_name)]
                sup = suppliers[sup_i]
                factor = Decimal(str(round(0.8 + 0.25 * p_idx, 2)))
                qty = (base_qty * factor).quantize(Decimal("0.01"))
                sec_qty = (base_sec * factor).quantize(Decimal("0.01")) if base_sec is not None else None
                rate = usd_rate if curr == Currency.USD else Decimal("1.00")
                total_uzs = (qty * price * rate).quantize(Decimal("0.01"))
                paid_uzs = (total_uzs * pay_ratio).quantize(Decimal("0.01"))
                d = today - timedelta(days=(25 - (idx * 2) % 24))
                create_material_income(
                    {
                        "project": proj,
                        "material": mat,
                        "supplier": sup,
                        "quantity": qty,
                        "secondary_quantity": sec_qty,
                        "size_spec": size_spec,
                        "unit_price": price,
                        "currency": curr,
                        "exchange_rate": rate,
                        "paid_amount_uzs": paid_uzs,
                        "payment_method": method,
                        "invoice_number": f"NK-{proj.id}{idx + 1:03d}",
                        "date": d,
                        "notes": "Obyektga olib kelindi",
                    },
                    operator,
                )

        # 7. Material Expenses & Inter-Project Transfers
        beton_m350 = mat_map[("BETON", "Beton M350")]
        armatura_16 = mat_map[("TEMIR", "Armatura A500C d16")]
        sement = mat_map[("SEMENT", "Portlandsment M500 (50kg)")]

        for proj in projects:
            create_material_expense(
                {
                    "project": proj,
                    "material": beton_m350,
                    "quantity": Decimal("22.00"),
                    "block_or_floor": "A-blok, 4-qavat plitasi",
                    "date": today - timedelta(days=3),
                    "notes": "Monolit quyish ishlari",
                },
                operator,
            )
            create_material_expense(
                {
                    "project": proj,
                    "material": sement,
                    "quantity": Decimal("8.00"),
                    "secondary_quantity": Decimal("160.00"),
                    "block_or_floor": "B-blok, suvoq ishlari",
                    "date": today - timedelta(days=1),
                    "notes": "Suvoq brigadasiga berildi",
                },
                operator,
            )

        create_material_transfer(
            {
                "from_project": projects[1],
                "to_project": projects[0],
                "material": armatura_16,
                "quantity": Decimal("4.00"),
                "date": today - timedelta(days=2),
                "notes": "Chilonzor obyektida zudlik bilan zarur bo'lgani uchun ko'chirildi",
            },
            operator,
        )

        # 8. Separate Supplier Payment (paying off part of Beton debt today)
        create_supplier_payment(
            {
                "project": projects[0],
                "supplier": suppliers[0],
                "category": cat_map["BETON"],
                "amount": Decimal("8500000.00"),
                "currency": Currency.UZS,
                "exchange_rate": Decimal("1.00"),
                "payment_method": PaymentMethod.BANK_TRANSFER,
                "date": today,
                "notes": "Beton qarzi bo'yicha qisman to'lov",
            },
            operator,
        )

        # 9. Worker Payroll & Extra/Daily Expenses (including today's entries)
        brigades = [
            ("Monolit brigadasi (Usta Baxtiyor)", "4-5 qavat karkas va kolonna"),
            ("G'isht teruvchilar (Usta Elyor)", "Tashqi devor terish"),
            ("Santexnika va Elektr brigadasi", "Ichki kommunikatsiya"),
        ]
        for idx, proj in enumerate(projects):
            b_name, b_work = brigades[idx % len(brigades)]
            create_worker_payroll(
                {
                    "project": proj,
                    "worker_or_brigade_name": b_name,
                    "work_description": b_work,
                    "accrued_amount_uzs": Decimal("48000000.00"),
                    "paid_amount_uzs": Decimal("35000000.00"),
                    "currency": Currency.UZS,
                    "exchange_rate": Decimal("1.00"),
                    "payment_method": PaymentMethod.CASH,
                    "date": today if idx == 0 else today - timedelta(days=idx * 3),
                    "notes": "Oylik avans va ish haqi",
                },
                operator,
            )
            create_project_expense(
                {
                    "project": proj,
                    "category": ExpenseCategory.MACHINERY if idx == 0 else ExpenseCategory.LOGISTICS,
                    "title": "Avtokran va beton nasos ijarasi" if idx == 0 else "Yuk tashish (Howo / Kamaz)",
                    "amount": Decimal("6400000.00") + Decimal(rng.randint(1, 5) * 500000),
                    "currency": Currency.UZS,
                    "exchange_rate": Decimal("1.00"),
                    "payment_method": PaymentMethod.CASH if idx % 2 == 0 else PaymentMethod.BANK_TRANSFER,
                    "date": today if idx < 2 else today - timedelta(days=4),
                    "notes": "Kunlik texnika xarajati",
                },
                operator,
            )

        _seed_housing_if_missing()

        self.stdout.write(
            self.style.SUCCESS(
                "QurilishERP test ma'lumotlari muvaffaqiyatli yuklandi (3 loyiha, 11 kategoriya, 30 kunlik operatsiyalar, 5 rol)."
            )
        )
