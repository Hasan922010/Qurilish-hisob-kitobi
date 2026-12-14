from decimal import Decimal
from django.db import migrations


def seed_beton_m150(apps, schema_editor):
    MaterialCategory = apps.get_model("warehouse", "MaterialCategory")
    Material = apps.get_model("warehouse", "Material")
    cat = MaterialCategory.objects.filter(code="BETON", is_cancelled=False).first()
    if cat is None:
        return
    Material.objects.get_or_create(
        category=cat,
        name="Beton M150 (B12.5)",
        defaults={
            "unit": "kub",
            "secondary_unit": "tonna",
            "secondary_per_unit": Decimal("2.300000"),
            "standard_length_m": Decimal("0.000"),
            "specs": "M150 (B12.5) tayyor beton (2300 kg/m3)",
        },
    )


class Migration(migrations.Migration):
    dependencies = [
        ("warehouse", "0010_seed_food_category"),
    ]

    operations = [
        migrations.RunPython(seed_beton_m150, migrations.RunPython.noop),
    ]
