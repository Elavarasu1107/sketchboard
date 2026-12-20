from dataclasses import dataclass

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.config import settings

bearer_scheme = HTTPBearer(auto_error=False)
_jwks_client: PyJWKClient | None = None


@dataclass(frozen=True, slots=True)
class IAMUser:
    id: str
    org_id: str
    app_id: str
    session_id: str
    is_platform_admin: bool
    roles: frozenset[str]

    @property
    def username(self) -> str:
        return self.id[:8]


def _get_jwks_client() -> PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        _jwks_client = PyJWKClient(settings.IAM_JWKS_URL)
    return _jwks_client


def decode_access_token(token: str) -> dict | None:
    try:
        signing_key = _get_jwks_client().get_signing_key_from_jwt(token)
        return jwt.decode(
            token,
            signing_key.key,
            algorithms=[settings.IAM_ALGORITHM],
            issuer=settings.IAM_ISSUER,
            options={"require": ["sub", "org_id", "app_id", "sid", "exp", "iat", "iss"]},
        )
    except Exception:
        return None


def _claims_to_user(payload: dict) -> IAMUser:
    return IAMUser(
        id=str(payload["sub"]),
        org_id=str(payload["org_id"]),
        app_id=str(payload["app_id"]),
        session_id=str(payload["sid"]),
        is_platform_admin=bool(payload.get("is_platform_admin", False)),
        roles=frozenset(payload.get("roles", [])),
    )


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> IAMUser:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    payload = decode_access_token(credentials.credentials)
    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired IAM token",
        )
    return _claims_to_user(payload)


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> IAMUser | None:
    if not credentials:
        return None
    payload = decode_access_token(credentials.credentials)
    if not payload or not payload.get("sub"):
        return None
    return _claims_to_user(payload)
