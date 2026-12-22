import asyncio
import time
from dataclasses import dataclass

import httpx
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.config import settings

bearer_scheme = HTTPBearer(auto_error=False)
_jwks_client: PyJWKClient | None = None
_ACTIVE_SESSION_TTL = 5.0
_SESSION_CACHE_MAX_SIZE = 2048
_session_cache: dict[str, tuple[float, bool]] = {}


def _prune_session_cache(now: float) -> None:
    if len(_session_cache) < _SESSION_CACHE_MAX_SIZE:
        return
    expired = [sid for sid, (exp, _) in _session_cache.items() if exp <= now]
    for sid in expired:
        _session_cache.pop(sid, None)
    if len(_session_cache) >= _SESSION_CACHE_MAX_SIZE:
        # Evict oldest entries if cache is still full under burst load
        overflow = len(_session_cache) - _SESSION_CACHE_MAX_SIZE + 1
        for sid in list(_session_cache.keys())[:overflow]:
            _session_cache.pop(sid, None)


@dataclass(frozen=True, slots=True)
class IAMUser:
    id: str
    org_id: str
    app_id: str
    session_id: str
    is_platform_admin: bool
    roles: frozenset[str]
    email: str = ""
    name: str = ""

    @property
    def username(self) -> str:
        if self.name:
            return self.name
        if self.email:
            return self.email.split("@")[0]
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
            audience=settings.IAM_APP_ID,
            options={
                "require": ["sub", "org_id", "app_id", "sid", "exp", "iat", "iss", "aud"],
                "verify_aud": True,
            },
        )
    except Exception:
        return None


async def decode_access_token_async(token: str) -> dict | None:
    """Run JWKS-backed JWT decode off the event loop to avoid blocking async workers."""
    return await asyncio.to_thread(decode_access_token, token)


def _claims_to_user(payload: dict) -> IAMUser:
    return IAMUser(
        id=str(payload["sub"]),
        org_id=str(payload["org_id"]),
        app_id=str(payload["app_id"]),
        session_id=str(payload["sid"]),
        is_platform_admin=bool(payload.get("is_platform_admin", False)),
        roles=frozenset(payload.get("roles", [])),
        email=str(payload.get("email", "")),
        name=str(payload.get("name", "")),
    )


async def _is_session_active(token: str, session_id: str) -> bool:
    """Confirm with IAM (cached 5s) that the session hasn't been revoked."""
    if session_id.startswith("m2m:"):
        return True
    now = time.monotonic()
    cached = _session_cache.get(session_id)
    if cached and cached[0] > now:
        return cached[1]
    url = f"{settings.IAM_API_URL.rstrip('/')}/auth/me"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, headers={"Authorization": f"Bearer {token}"})
        active = resp.status_code == 200
    except httpx.RequestError:
        # Fail open on transient IAM network blip since JWT signature/exp already passed
        active = True
    _prune_session_cache(now)
    _session_cache[session_id] = (now + _ACTIVE_SESSION_TTL, active)
    return active


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> IAMUser:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    payload = await decode_access_token_async(credentials.credentials)
    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired IAM token",
        )
    user = _claims_to_user(payload)
    if not await _is_session_active(credentials.credentials, user.session_id):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been revoked",
        )
    return user


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> IAMUser | None:
    if not credentials:
        return None
    payload = await decode_access_token_async(credentials.credentials)
    if not payload or not payload.get("sub"):
        return None
    user = _claims_to_user(payload)
    if not await _is_session_active(credentials.credentials, user.session_id):
        return None
    return user
