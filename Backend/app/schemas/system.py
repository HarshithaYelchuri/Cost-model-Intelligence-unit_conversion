from pydantic import BaseModel
from typing import Optional
from uuid import UUID
from datetime import datetime


class SystemMetricResponse(BaseModel):
    id: UUID
    metric_name: str
    value: float
    max_value: Optional[float] = None
    unit: Optional[str] = None
    status: str
    recorded_at: datetime

    model_config = {"from_attributes": True}


class SystemAlertResponse(BaseModel):
    id: UUID
    type: str
    title: str
    message: str
    source: Optional[str] = None
    resolved: bool
    created_at: datetime
    resolved_at: Optional[datetime] = None
    resolved_by: Optional[UUID] = None

    model_config = {"from_attributes": True}


class SystemAlertResolve(BaseModel):
    resolved: bool = True


class JobLogResponse(BaseModel):
    id: UUID
    type: str
    name: str
    status: str
    start_time: datetime
    end_time: Optional[datetime] = None
    duration_seconds: Optional[int] = None
    duration_display: Optional[str] = None
    triggered_by: Optional[UUID] = None
    triggered_by_name: Optional[str] = None
    error_message: Optional[str] = None

    model_config = {"from_attributes": True}


class SearchResultItem(BaseModel):
    type: str
    id: UUID
    name: str
    subtitle: Optional[str] = None
    status: Optional[str] = None
    path: str


class FederatedSearchResponse(BaseModel):
    query: str
    results: list[SearchResultItem] = []
    total: int = 0
