"""
Idempotent dashboard demo data — safe on DBs that already ran scripts.seed_data.

Adds / backfills:
  - validation_reports for any cost_model missing one
  - pending_actions, activity_logs, notifications if those tables are empty (or sparse)

Run: python -m scripts.seed_dashboard_demo

Requires existing users (admin@costmodel.io, analyst@costmodel.io) and at least one cost model.
"""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone

from dateutil.relativedelta import relativedelta
from sqlalchemy import func, select

from app.database import AsyncSessionLocal
from app.models.activity import ActivityLog, Notification, PendingAction
from app.models.contract import Contract
from app.models.cost_model import CostModel
from app.models.user import User
from app.models.validation import ValidationReport


def _report_status_for_cm(cm: CostModel) -> str:
    return {
        "Draft": "Pending",
        "Pending Validation": "In Progress",
        "Validated": "Passed",
        "Approved": "Passed",
        "Rejected": "Failed",
    }.get(cm.status, "Pending")


async def seed_dashboard_demo() -> None:
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        admin = (
            await db.execute(select(User).where(User.email == "admin@costmodel.io"))
        ).scalar_one_or_none()
        analyst = (
            await db.execute(select(User).where(User.email == "analyst@costmodel.io"))
        ).scalar_one_or_none()
        if not admin or not analyst:
            print("Missing users. Run `python -m scripts.seed_data` on an empty database first.")
            return

        cms = (await db.execute(select(CostModel).order_by(CostModel.uploaded_at))).scalars().all()
        if not cms:
            print("No cost models found. Run full seed or create cost models first.")
            return

        added_vr = 0
        for i, cm in enumerate(cms):
            existing = (
                await db.execute(
                    select(ValidationReport).where(ValidationReport.cost_model_id == cm.id)
                )
            ).scalar_one_or_none()
            if existing:
                continue
            month_back = i % 6
            vr_created = now - relativedelta(months=month_back, days=(i % 12) + 1)
            st = _report_status_for_cm(cm)
            completed_at = None
            if st in ("Passed", "Failed"):
                completed_at = vr_created + timedelta(days=2 + (i % 3))
            discrepancies = 4 if st == "Failed" else (1 if i % 7 == 0 else 0)
            overall = 72 if st == "Passed" else (41 if st == "Failed" else None)
            db.add(
                ValidationReport(
                    cost_model_id=cm.id,
                    cost_model_name=cm.name,
                    vendor_name=cm.vendor_name,
                    status=st,
                    overall_score=overall,
                    discrepancies=discrepancies,
                    total_checks=10,
                    passed_checks=8 if st == "Passed" else (3 if st == "Failed" else 0),
                    created_at=vr_created,
                    completed_at=completed_at,
                    reviewed_by=admin.id if completed_at else None,
                )
            )
            added_vr += 1

        pa_count = (await db.execute(select(func.count()).select_from(PendingAction))).scalar() or 0
        added_pa = 0
        if pa_count == 0:
            pending_specs = [
                ("Review ADM April Pricing discrepancies", "review", "high", date.today() + timedelta(days=2), analyst, 65),
                ("Approve Ingredion Specialty follow-up model", "approve", "medium", date.today() + timedelta(days=4), admin, 90),
                ("Upload Q2 cost models for Cargill", "upload", "high", date.today() + timedelta(days=1), analyst, 30),
                ("Validate Barry Callebaut seasonal adjustment", "validate", "medium", date.today() + timedelta(days=5), admin, 50),
                ("Review Kerry contract renewal terms", "review", "low", date.today() + timedelta(days=14), analyst, 10),
            ]
            for title, typ, prio, due, assignee, prog in pending_specs:
                db.add(
                    PendingAction(
                        title=title,
                        type=typ,
                        priority=prio,
                        due_date=due,
                        assignee_id=assignee.id,
                        assignee_name=assignee.name,
                        progress=prog,
                        status="pending",
                    )
                )
                added_pa += 1

        act_count = (await db.execute(select(func.count()).select_from(ActivityLog))).scalar() or 0
        added_act = 0
        if act_count < 4:
            activity_specs = [
                (admin, "Uploaded Cargill Q1 2026 cost model for validation", "upload", "cost_model"),
                (analyst, "Approved Ingredion Specialty Model after review", "approve", "cost_model"),
                (analyst, "Rejected Kerry Flavor Pricing — variance threshold exceeded", "reject", "cost_model"),
                (admin, "Completed validation run for Barry Callebaut Cocoa Model", "validate", "validation_report"),
                (analyst, "Added comment on ADM April Pricing line items", "comment", "cost_model"),
                (admin, "Created vendor profile for Olam International", "create", "vendor"),
                (analyst, "Uploaded Tate & Lyle Sweetener Q3 supporting documents", "upload", "cost_model"),
                (admin, "Validated Givaudan Vanilla Q4 model — minor variances", "validate", "validation_report"),
            ]
            for idx, (u, action, atype, etype) in enumerate(activity_specs):
                ts = now - timedelta(hours=2 + idx * 3)
                db.add(
                    ActivityLog(
                        user_id=u.id,
                        user_name=u.name,
                        user_avatar=u.avatar,
                        action=action,
                        entity_type=etype,
                        activity_type=atype,
                        created_at=ts,
                    )
                )
                added_act += 1

        n_count = (
            await db.execute(select(func.count()).select_from(Notification).where(Notification.user_id == admin.id))
        ).scalar() or 0
        added_n = 0
        if n_count == 0:
            for ntype, title, msg, path in [
                ("info", "Validation queued", "ADM April Pricing is ready for validation.", "/validation"),
                ("warning", "Contract processing", "Barry Callebaut Cocoa contract is in AI processing.", "/contracts"),
                ("success", "Model approved", "Ingredion Specialty Model was approved.", "/cost-models"),
            ]:
                db.add(
                    Notification(
                        user_id=admin.id,
                        type=ntype,
                        title=title,
                        message=msg,
                        path=path,
                        is_read=False,
                    )
                )
                added_n += 1

        # Sidebar: ensure at least one contract in AI Processing (pick Barry Callebaut if present)
        ai_contract = (
            await db.execute(select(Contract).where(Contract.status == "AI Processing").limit(1))
        ).scalar_one_or_none()
        if not ai_contract:
            barry = (
                await db.execute(
                    select(Contract).where(Contract.vendor_name.ilike("%Barry Callebaut%")).limit(1)
                )
            ).scalar_one_or_none()
            if barry:
                barry.status = "AI Processing"
                print("  - Set Barry Callebaut contract status to AI Processing (sidebar badge demo).")

        await db.commit()
        print("Dashboard demo seed complete.")
        print(f"  - Validation reports added: {added_vr}")
        print(f"  - Pending actions added: {added_pa}")
        print(f"  - Activity log rows added: {added_act}")
        print(f"  - Notifications added: {added_n}")


if __name__ == "__main__":
    asyncio.run(seed_dashboard_demo())
