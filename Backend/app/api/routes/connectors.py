from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas.connectors import ConnectorsOverviewResponse
from app.services import connectors_data

router = APIRouter(prefix="/connectors", tags=["Connectors"])


@router.get("", response_model=ConnectorsOverviewResponse)
async def get_connectors_overview(db: AsyncSession = Depends(get_db)):
    """Procurement connector cards + recent sync rows (from mock procurement PDF ingest history)."""
    return await connectors_data.build_connectors_overview(db)
