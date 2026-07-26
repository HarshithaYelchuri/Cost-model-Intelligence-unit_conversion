"""Connectors page: procurement connector stats from ``procurement_mock_processed_pdfs``."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Tuple

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.procurement_mock import ProcurementMockProcessedPdf
from app.schemas.connectors import (
    ConnectorCardResponse,
    ConnectorSyncActivityItem,
    ConnectorsOverviewResponse,
)

# Static catalog (IDs match POST /contracts/procurement-sync body.connector)
_CONNECTOR_DEFS: Tuple[dict, ...] = (
    {
        "id": "sap-ariba",
        "name": "SAP Ariba",
        "provider": "SAP",
        "purpose": "Contract data feed",
        "category": "CONTRACT SOURCES",
    },
    {
        "id": "coupa",
        "name": "Coupa",
        "provider": "Coupa Software",
        "purpose": "Procurement data feed",
        "category": "CONTRACT SOURCES",
    },
)


def _relative_time_ago(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    secs = int((now - dt).total_seconds())
    if secs < 0:
        secs = 0
    if secs < 60:
        return "just now"
    mins = secs // 60
    if mins < 60:
        return f"{mins} min ago"
    hrs = secs // 3600
    if hrs < 24:
        return f"{hrs}h ago"
    days = secs // 86400
    return f"{days}d ago"


def _format_log_ts(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.strftime("%b %d, %H:%M")


_DISPLAY_NAME = {"sap-ariba": "SAP Ariba", "coupa": "Coupa"}


async def _stats_for_connector(
    db: AsyncSession, connector_id: str
) -> Tuple[int, datetime | None]:
    cnt_q = select(func.count()).select_from(ProcurementMockProcessedPdf).where(
        ProcurementMockProcessedPdf.connector == connector_id
    )
    count = int((await db.execute(cnt_q)).scalar() or 0)
    max_q = select(func.max(ProcurementMockProcessedPdf.processed_at)).where(
        ProcurementMockProcessedPdf.connector == connector_id
    )
    last = (await db.execute(max_q)).scalar_one_or_none()
    return count, last


async def _mini_log_for_connector(db: AsyncSession, connector_id: str, limit: int = 3) -> List[str]:
    stmt = (
        select(ProcurementMockProcessedPdf)
        .where(ProcurementMockProcessedPdf.connector == connector_id)
        .order_by(ProcurementMockProcessedPdf.processed_at.desc())
        .limit(limit)
    )
    rows = list((await db.execute(stmt)).scalars().all())
    out: List[str] = []
    for r in rows:
        ts = r.processed_at
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        label = _format_log_ts(ts)
        fn = (r.filename or "").strip() or "document.pdf"
        out.append(f"{label} — imported {fn}")
    return out


async def build_connectors_overview(db: AsyncSession) -> ConnectorsOverviewResponse:
    cards: List[ConnectorCardResponse] = []
    for d in _CONNECTOR_DEFS:
        cid = d["id"]
        count, last_at = await _stats_for_connector(db, cid)
        last_sync = _relative_time_ago(last_at) if last_at else "Never"
        mini = await _mini_log_for_connector(db, cid, 3)
        cards.append(
            ConnectorCardResponse(
                id=cid,
                name=d["name"],
                provider=d["provider"],
                purpose=d.get("purpose"),
                category=d["category"],
                status="Connected",
                last_sync=last_sync,
                records_synced=count,
                sync_direction="Inbound",
                mini_log=mini,
                sync_supported=True,
            )
        )

    act_stmt = (
        select(ProcurementMockProcessedPdf)
        .order_by(ProcurementMockProcessedPdf.processed_at.desc())
        .limit(25)
    )
    act_rows = list((await db.execute(act_stmt)).scalars().all())
    activity: List[ConnectorSyncActivityItem] = []
    for r in act_rows:
        conn_id = r.connector or ""
        display = _DISPLAY_NAME.get(conn_id, conn_id or "Connector")
        ts = r.processed_at
        if ts and ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        activity.append(
            ConnectorSyncActivityItem(
                connector=display,
                sync_type="Manual",
                status="Success",
                records_pulled=1,
                records_created=1 if r.contract_id else 0,
                records_updated=0,
                duration="—",
                timestamp=_relative_time_ago(ts) if ts else "—",
            )
        )

    return ConnectorsOverviewResponse(connectors=cards, recent_sync_activity=activity)
