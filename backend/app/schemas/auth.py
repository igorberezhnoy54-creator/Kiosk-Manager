"""Схемы авторизации (SPEC/03-API.md, раздел auth)."""
import uuid

from pydantic import BaseModel, ConfigDict, Field


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=255)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    role: str


class TokenPair(BaseModel):
    access: str
    refresh: str
    user: UserOut


class RefreshRequest(BaseModel):
    refresh: str = Field(min_length=1)


class AccessToken(BaseModel):
    access: str


class PasswordChangeRequest(BaseModel):
    """POST /api/auth/password — смена своего пароля."""

    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=4, max_length=255)


class OkResponse(BaseModel):
    ok: bool = True
