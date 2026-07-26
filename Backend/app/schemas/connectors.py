from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class ConnectorCardResponse(BaseModel):
    """One connector card on the Connectors page (metadata + DB-backed stats)."""

    id: str
    name: str
    provider: str
    purpose: Optional[str] = None
    category: str
    status: Literal["Connected", "Syncing", "Disconnected", "Error"] = "Connected"
    last_sync: str = Field(description="Relative label e.g. '23 min ago', or 'Never'")
    records_synced: int = 0
    total_records: Optional[int] = None
    sync_direction: str = "Inbound"
    additional_info: Optional[str] = None
    mini_log: List[str] = Field(default_factory=list)
    sync_supported: bool = True


class ConnectorSyncActivityItem(BaseModel):
    """One row in Recent Sync Activity (from procurement mock sync history)."""

    connector: str
    sync_type: str = "Manual"
    status: str = "Success"
    records_pulled: int = 1
    records_created: int = 1
    records_updated: int = 0
    duration: str = "—"
    timestamp: str


class ConnectorsOverviewResponse(BaseModel):
    """GET /connectors — cards + recent activity."""

    connectors: List[ConnectorCardResponse] = Field(default_factory=list)
    recent_sync_activity: List[ConnectorSyncActivityItem] = Field(default_factory=list)
