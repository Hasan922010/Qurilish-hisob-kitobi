from decimal import Decimal
from django.db import migrations


PREFIXES = {
    "HOUSE_PURCHASE": "UP",
    "HOUSE_PAYMENT": "UT",
    "ALLOWANCE": "KP",
}


def _merge_and_backfill(apps, schema_editor):
    DocumentGroup = apps.get_model("warehouse", "DocumentGroup")
    MaterialIncome = apps.get_model("warehouse", "MaterialIncome")
    MaterialExpense = apps.get_model("warehouse", "MaterialExpense")
    MaterialTransfer = apps.get_model("warehouse", "MaterialTransfer")
    SupplierPayment = apps.get_model("finance", "SupplierPayment")
    WorkerPayroll = apps.get_model("finance", "WorkerPayroll")
    ProjectExpense = apps.get_model("finance", "ProjectExpense")
    ProjectRevenue = apps.get_model("finance", "ProjectRevenue")
    HousePurchase = apps.get_model("finance", "HousePurchase")
    HousePurchasePayment = apps.get_model("finance", "HousePurchasePayment")
    ApartmentAllowance = apps.get_model("finance", "ApartmentAllowance")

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

    def backfill_housing_model(model_cls, doc_type: str):
        objs = list(model_cls.objects.filter(doc_group__isnull=True).order_by("created_at", "id"))
        prev = None
        curr_grp = None
        for obj in objs:
            same_batch = (
                prev is not None
                and curr_grp is not None
                and obj.project_id == prev.project_id
                and obj.date == prev.date
                and obj.created_by_id == prev.created_by_id
                and obj.is_cancelled == prev.is_cancelled
                and (obj.created_at - prev.created_at).total_seconds() <= 2.5
            )
            if not same_batch:
                curr_grp = DocumentGroup.objects.create(
                    doc_type=doc_type,
                    doc_number=next_number(doc_type, obj.date.year),
                    status="CANCELLED" if obj.is_cancelled else "POSTED",
                    project_id=obj.project_id,
                    date=obj.date,
                    notes=obj.notes or "",
                    header_payload={"project": obj.project_id, "date": obj.date.isoformat()},
                    rows_payload=[],
                    created_by_id=obj.created_by_id,
                    is_cancelled=obj.is_cancelled,
                    cancelled_at=obj.cancelled_at,
                    cancelled_by_id=obj.cancelled_by_id,
                    cancel_reason=obj.cancel_reason or "",
                )
            model_cls.objects.filter(pk=obj.pk).update(doc_group=curr_grp)
            prev = obj

    backfill_housing_model(HousePurchase, "HOUSE_PURCHASE")
    backfill_housing_model(HousePurchasePayment, "HOUSE_PAYMENT")
    backfill_housing_model(ApartmentAllowance, "ALLOWANCE")

    # Merge single-row backfilled DocumentGroups (rows_payload=[]) created within 2.5s in the same batch
    model_by_type = {
        "INCOME": MaterialIncome,
        "EXPENSE": MaterialExpense,
        "TRANSFER": MaterialTransfer,
        "PAYMENT": SupplierPayment,
        "PAYROLL": WorkerPayroll,
        "EXTRA": ProjectExpense,
        "REVENUE": ProjectRevenue,
    }

    for doc_type, child_cls in model_by_type.items():
        single_rows = []
        groups = list(
            DocumentGroup.objects.filter(doc_type=doc_type, rows_payload=[], status__in=["POSTED", "CANCELLED"])
            .order_by("id")
        )
        for grp in groups:
            children = list(child_cls.objects.filter(doc_group=grp).order_by("id"))
            if len(children) != 1:
                continue
            single_rows.append((grp, children[0]))

        single_rows.sort(key=lambda pair: (pair[1].created_at, pair[0].id))
        prev_pair = None
        keeper_grp = None
        groups_to_delete = []

        for grp, child in single_rows:
            if prev_pair is not None and keeper_grp is not None:
                p_grp, p_child = prev_pair
                hdr = grp.header_payload or {}
                k_hdr = keeper_grp.header_payload or {}
                same_meta = (
                    grp.project_id == p_grp.project_id
                    and grp.secondary_project_id == p_grp.secondary_project_id
                    and grp.date == p_grp.date
                    and grp.created_by_id == p_grp.created_by_id
                    and grp.is_cancelled == p_grp.is_cancelled
                    and hdr.get("currency", "") == k_hdr.get("currency", "")
                    and hdr.get("exchange_rate", "") == k_hdr.get("exchange_rate", "")
                    and hdr.get("payment_method", "") == k_hdr.get("payment_method", "")
                    and (child.created_at - p_child.created_at).total_seconds() <= 2.5
                )
                if same_meta:
                    child_cls.objects.filter(pk=child.pk).update(doc_group=keeper_grp)
                    if doc_type == "INCOME" and "paid_amount_uzs" in hdr:
                        old_paid = Decimal(str(k_hdr.get("paid_amount_uzs") or "0"))
                        add_paid = Decimal(str(hdr.get("paid_amount_uzs") or "0"))
                        k_hdr["paid_amount_uzs"] = f"{(old_paid + add_paid):.2f}"
                        keeper_grp.header_payload = k_hdr
                        keeper_grp.save(update_fields=["header_payload", "updated_at"])
                    groups_to_delete.append(grp.pk)
                    prev_pair = (grp, child)
                    continue

            keeper_grp = grp
            prev_pair = (grp, child)

        if groups_to_delete:
            DocumentGroup.objects.filter(pk__in=groups_to_delete).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("warehouse", "0007_alter_documentgroup_doc_type"),
        ("finance", "0008_apartmentallowance_doc_group_housepurchase_doc_group_and_more"),
    ]

    operations = [
        migrations.RunPython(_merge_and_backfill, migrations.RunPython.noop),
    ]
