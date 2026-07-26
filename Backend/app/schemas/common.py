from typing import TypeVar, Generic, List, Optional
from pydantic import BaseModel
from uuid import UUID

T = TypeVar("T")


class PaginatedResponse(BaseModel, Generic[T]):
    items: List[T]
    total: int
    page: int
    page_size: int
    total_pages: int


class MessageResponse(BaseModel):
    message: str


class IDResponse(BaseModel):
    id: UUID
    message: str
