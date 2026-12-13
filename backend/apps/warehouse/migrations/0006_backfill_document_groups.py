from django.db import migrations


PREFIXES = {
    "INCOME": "KR",
    "EXPENSE": "SF",
    "TRANSFER": "KC",
    "PAYMENT": "TL",
    "PAYROLL": "IH",
    "EXTRA": "XR",
    "REVENUE": "PY",
}


def backfill_groups(apps, schema_editor):
    DocumentGroup = apps.get_model("warehouse", "DocumentGroup")
    MaterialIncome = apps.get_model("warehouse", "MaterialIncome")
    MaterialExpense = apps.get_model("warehouse", "MaterialExpense")
    MaterialTransfer = apps.get_model("warehouse", "MaterialTransfer")
    SupplierPayment = apps.get_model("finance", "SupplierPayment")
    WorkerPayroll = apps.get_model("finance", "WorkerPayroll")
    ProjectExpense = apps.get_model("finance", "ProjectExpense")
    ProjectRevenue = apps.get_model("finance", "ProjectRevenue")

    seq_cache: dict[tuple[str, int], int] = {}

    def next_number(doc_type: str, year: int) -> str:
        prefix = PREFIXES[doc_type]
        key = (doc_type, year)
        if key not in seq_cache:
            stem = f"{prefix}-{year}-"
            max_n = 0
            for code in DocumentGroup.objects.filter(doc_number__startswith=stem).values_list("doc_number", flat=True):
                tail = code[len(stem):]
                if tail.isdigit():
                    max_n = max(max_n, int(tail))
            seq_cache[key] = max_n
        seq_cache[key] += 1
        return f"{prefix}-{year}-{seq_cache[key]:04d}"

    def backfill_model(model_cls, doc_type: str, is_transfer: bool = False, extra_filter: dict | None = None):
        qs = model_cls.objects.filter(doc_group__isnull=True)
        if extra_filter:
            qs = qs.filter(**extra_filter)
        for obj in qs.order_by("date", "id").iterator():
            proj_id = obj.from_project_id if is_transfer else obj.project_id
            sec_proj_id = obj.to_project_id if is_transfer else None
            header = {"project": proj_id, "date": obj.date.isoformat(), "notes": obj.notes or ""}
            if is_transfer:
                header["from_project"] = obj.from_project_id
                header["to_project"] = obj.to_project_id
            if hasattr(obj, "currency"):
                header["currency"] = obj.currency
                header["exchange_rate"] = f"{obj.exchange_rate}"
            if hasattr(obj, "payment_method"):
                header["payment_method"] = obj.payment_method
            if hasattr(obj, "paid_amount_uzs"):
                header["paid_amount_uzs"] = f"{obj.paid_amount_uzs}"

            grp = DocumentGroup.objects.create(
                doc_type=doc_type,
                doc_number=next_number(doc_type, obj.date.year),
                status="CANCELLED" if obj.is_cancelled else "POSTED",
                project_id=proj_id,
                secondary_project_id=sec_proj_id,
                date=obj.date,
                notes=obj.notes or "",
                header_payload=header,
                rows_payload=[],
                created_by_id=obj.created_by_id,
                is_cancelled=obj.is_cancelled,
                cancelled_at=obj.cancelled_at,
                cancelled_by_id=obj.cancelled_by_id,
                cancel_reason=obj.cancel_reason or "",
            )
            model_cls.objects.filter(pk=obj.pk).update(doc_group=grp)

    backfill_model(MaterialIncome, "INCOME")
    backfill_model(MaterialExpense, "EXPENSE")
    backfill_model(MaterialTransfer, "TRANSFER", is_transfer=True)
    backfill_model(SupplierPayment, "PAYMENT", extra_filter={"material_income__isnull": True})
    backfill_model(WorkerPayroll, "PAYROLL")
    backfill_model(ProjectExpense, "EXTRA")
    backfill_model(ProjectRevenue, "REVENUE")


class Migration(migrations.Migration):
    dependencies = [
        ("warehouse", "0005_documentgroup_materialexpense_doc_group_and_more"),
        ("finance", "0007_projectexpense_doc_group_projectrevenue_doc_group_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_groups, migrations.RunPython.noop),
    ]
