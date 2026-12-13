from django.db import migrations


def seed_food_category(apps, schema_editor):
    MaterialCategory = apps.get_model("warehouse", "MaterialCategory")
    MaterialCategory.objects.get_or_create(
        code="FOOD",
        defaults={
            "name": "Oziq-ovqat",
            "unit_label": "kg",
            "secondary_unit_label": "dona",
            "display_order": 12,
            "is_system": True,
        },
    )


class Migration(migrations.Migration):
    dependencies = [
        ("warehouse", "0009_active_partial_indexes"),
    ]

    operations = [
        migrations.RunPython(seed_food_category, migrations.RunPython.noop),
    ]
