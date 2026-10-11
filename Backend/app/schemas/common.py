from typing import TypeVar, Generic, List, Optional
from pydantic import BaseModel
from uuid import UUID

T = TypeVar("T")
#The type of item can change depending on where I use this response

class PaginatedResponse(BaseModel, Generic[T]):
    items: List[T]
    total: int
    page: int
    page_size: int
    total_pages: int


class MessageResponse(BaseModel):
    message: str

#This is useful when an operation creates something and you want to return:
# The newly created object's ID
# A human-readable message
class IDResponse(BaseModel):
    id: UUID
    message: str
