from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


# --- IAM User Schema ---

class UserOut(BaseModel):
    id: str
    org_id: str
    app_id: str
    is_platform_admin: bool = False
    roles: list[str] = Field(default_factory=list)


# --- Board & Collaborator Schemas ---

class CollaboratorAdd(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    role: Literal["viewer", "editor"] = "editor"


class OwnershipTransfer(BaseModel):
    new_owner_id: str = Field(min_length=1, max_length=64)


class CollaboratorOut(BaseModel):
    user_id: str
    username: str
    email: str = ""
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
