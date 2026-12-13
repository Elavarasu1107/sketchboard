from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field


# --- Auth & User Schemas ---

class UserRegister(BaseModel):
    username: str = Field(min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_.-]+$")
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class UserLogin(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    id: str
    username: str
    email: str
    created_at: datetime

    model_config = {"from_attributes": True}


class UserSearchOut(BaseModel):
    id: str
    username: str
    email: str

    model_config = {"from_attributes": True}


class UserUpdate(BaseModel):
    username: str | None = Field(default=None, min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_.-]+$")
    email: EmailStr | None = None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=6, max_length=128)


class AccountDelete(BaseModel):
    password: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Board & Collaborator Schemas ---

class CollaboratorAdd(BaseModel):
    username_or_email: str
    role: Literal["viewer", "editor"] = "editor"


class OwnershipTransfer(BaseModel):
    new_owner_id: str


class CollaboratorOut(BaseModel):
    user_id: str
    username: str
    email: str
    role: str


class BoardCreate(BaseModel):
    name: str = Field(default="Untitled Board", min_length=1, max_length=255)


class BoardUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    public_access: Literal["none", "viewer", "editor"] | None = None


class BoardElementSchema(BaseModel):
    id: str
    type: Literal["pen", "rect", "ellipse", "line", "arrow", "text", "sticky"]
    x: float
    y: float
    width: float = 0.0
    height: float = 0.0
    data: dict[str, Any] = Field(default_factory=dict)
    z_index: int = 0
    is_deleted: bool = False

    model_config = {"from_attributes": True}


class BoardOut(BaseModel):
    id: str
    name: str
    owner_id: str
    owner_username: str
    share_token: str
    public_access: str
    role: str
    created_at: datetime
    updated_at: datetime


class BoardDetailOut(BoardOut):
    elements: list[BoardElementSchema] = Field(default_factory=list)
    collaborators: list[CollaboratorOut] = Field(default_factory=list)
