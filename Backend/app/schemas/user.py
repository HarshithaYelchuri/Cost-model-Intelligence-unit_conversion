from pydantic import BaseModel, EmailStr, field_validator
from typing import Optional
from uuid import UUID
from datetime import datetime

_USER_ROLES = frozenset({"admin", "analyst", "viewer", "manager", "finance"})

# --- Request ---
class UserCreate(BaseModel):
    email: EmailStr
    name: str
    role: str = "analyst"
    department: Optional[str] = None
    phone: Optional[str] = None
    timezone: Optional[str] = "UTC"
    password: Optional[str] = None

#Change only the fields I provide
class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    name: Optional[str] = None
    role: Optional[str] = None
    department: Optional[str] = None
    phone: Optional[str] = None    
    timezone: Optional[str] = None
    avatar: Optional[str] = None
    preferences: Optional[dict] = None
    password: Optional[str] = None  # hashed server-side; omit to leave unchanged

    @field_validator("role")
    @classmethod
    def role_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in _USER_ROLES:
            raise ValueError("role must be admin, analyst, viewer, manager, or finance")
        return v

    @field_validator("password")
    @classmethod
    def password_min_len(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: Optional[str] = None


# --- Response ---
class UserResponse(BaseModel):
    id: UUID
    email: str
    name: str
    avatar: Optional[str] = None
    role: str
    department: Optional[str] = None
    phone: Optional[str] = None
    timezone: Optional[str] = None
    preferences: Optional[dict] = None
    created_at: datetime
    last_login: Optional[datetime] = None
    #You can construct this schema by reading attributes from an object.
    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
