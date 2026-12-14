from django.db import migrations


def seed_brigades_and_opening_expense(apps, schema_editor):
    ExpenseType = apps.get_model("finance", "ExpenseType")
    Brigade = apps.get_model("finance", "Brigade")

    ExpenseType.objects.get_or_create(
        code="OPENING_EXPENSE",
        defaults={
            "name": "Ostatka (Boshlang'ich xarajat)",
            "display_order": 0,
            "is_system": True,
        },
    )

    active_count = Brigade.objects.filter(is_cancelled=False).count()
    idx = 1
    while active_count < 10 and idx <= 20:
        name = f"{idx}-Ustalar brigadasi"
        if not Brigade.objects.filter(name=name).exists():
            Brigade.objects.create(name=name, specialty=f"Usta {idx}")
            active_count += 1
        idx += 1


class Migration(migrations.Migration):
    dependencies = [
        ("finance", "0009_active_partial_indexes"),
    ]

    operations = [
        migrations.RunPython(seed_brigades_and_opening_expense, migrations.RunPython.noop),
    ]
