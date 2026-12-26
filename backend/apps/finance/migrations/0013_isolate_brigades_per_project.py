from django.db import migrations
from django.utils import timezone


def isolate_brigades_per_project(apps, schema_editor):
    """Assign/split any legacy project-less brigades per project and archive unused templates."""
    Brigade = apps.get_model("finance", "Brigade")
    WorkerPayroll = apps.get_model("finance", "WorkerPayroll")
    now = timezone.now()

    for br in Brigade.objects.filter(project__isnull=True, is_cancelled=False).order_by("id"):
        proj_ids = list(
            WorkerPayroll.objects.filter(brigade_id=br.id, is_cancelled=False)
            .order_by("id")
            .values_list("project_id", flat=True)
        )
        seen = []
        for pid in proj_ids:
            if pid not in seen:
                seen.append(pid)
        if not seen:
            all_proj_ids = list(
                WorkerPayroll.objects.filter(brigade_id=br.id)
                .order_by("id")
                .values_list("project_id", flat=True)
            )
            for pid in all_proj_ids:
                if pid not in seen:
                    seen.append(pid)

        if len(seen) == 1:
            existing = (
                Brigade.objects.filter(project_id=seen[0], name__iexact=br.name, is_cancelled=False)
                .exclude(pk=br.id)
                .first()
            )
            if existing:
                WorkerPayroll.objects.filter(brigade_id=br.id).update(brigade_id=existing.id)
                br.is_cancelled = True
                br.cancel_reason = "Loyihaga biriktirilgan brigadaga birlashtirildi"
                br.cancelled_at = now
                br.save(update_fields=["is_cancelled", "cancel_reason", "cancelled_at"])
            else:
                br.project_id = seen[0]
                br.save(update_fields=["project"])
        elif len(seen) >= 2:
            first_pid = seen[0]
            first_existing = (
                Brigade.objects.filter(project_id=first_pid, name__iexact=br.name, is_cancelled=False)
                .exclude(pk=br.id)
                .first()
            )
            if first_existing:
                WorkerPayroll.objects.filter(brigade_id=br.id, project_id=first_pid).update(
                    brigade_id=first_existing.id
                )
            for extra_pid in seen[1:]:
                target = Brigade.objects.filter(
                    project_id=extra_pid, name__iexact=br.name, is_cancelled=False
                ).first()
                if target is None:
                    target = Brigade.objects.create(
                        project_id=extra_pid,
                        name=br.name,
                        leader_name=br.leader_name,
                        phone=br.phone,
                        specialty=br.specialty,
                        notes=br.notes,
                        created_by_id=br.created_by_id,
                    )
                WorkerPayroll.objects.filter(brigade_id=br.id, project_id=extra_pid).update(brigade_id=target.id)
            if first_existing:
                br.is_cancelled = True
                br.cancel_reason = "Loyiha kesimida ajratildi"
                br.cancelled_at = now
                br.save(update_fields=["is_cancelled", "cancel_reason", "cancelled_at"])
            else:
                br.project_id = first_pid
                br.save(update_fields=["project"])
        elif br.created_by_id is None and br.name.endswith("-Ustalar brigadasi"):
            br.is_cancelled = True
            br.cancel_reason = "Loyiha kesimiga o'tishda bo'sh shablon arxivlandi"
            br.cancelled_at = now
            br.save(update_fields=["is_cancelled", "cancel_reason", "cancelled_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("finance", "0012_openingsupplierdebt_fin_osd_sup_active_idx_and_more"),
    ]

    operations = [
        migrations.RunPython(isolate_brigades_per_project, migrations.RunPython.noop),
    ]
