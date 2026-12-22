import base64
import hashlib
import secrets

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel

from app.auth import IAMUser, get_current_user
from app.config import settings

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SsoCallbackIn(BaseModel):
    code: str
    code_verifier: str
    redirect_uri: str
    device_info: str = "Sketchboard Web"


class RefreshIn(BaseModel):
    refresh_token: str


async def _forward_iam(
    method: str,
    path: str,
    *,
    json_body: dict | None = None,
    params: dict[str, str] | None = None,
    auth_header: str | None = None,
) -> dict:
    url = f"{settings.IAM_API_URL.rstrip('/')}{path}"
    headers: dict[str, str] = {}
    if auth_header:
        headers["Authorization"] = auth_header

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.request(
                method, url, json=json_body, params=params, headers=headers
            )
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"IAM service unavailable: {exc.__class__.__name__}",
        ) from exc

    if resp.status_code >= 400:
        try:
            detail = resp.json().get("detail", resp.text)
        except ValueError:
            detail = resp.text or "IAM request failed"
        raise HTTPException(status_code=resp.status_code, detail=detail)

    return resp.json()


def _pkce_pair() -> tuple[str, str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    state = secrets.token_urlsafe(16)
    return verifier, challenge, state


@router.get("/sso-config")
async def sso_config():
    """Public Hosted SSO config + server-generated PKCE S256 challenge (works over HTTP LAN)."""
    verifier, challenge, state = _pkce_pair()
    iam_login_url = settings.get("IAM_LOGIN_URL", "http://192.168.10.2:8011/login")
    iam_profile_url = settings.get(
        "IAM_PROFILE_URL", iam_login_url.rsplit("/", 1)[0] + "/profile"
    )
    return {
        "iam_login_url": iam_login_url,
        "iam_profile_url": iam_profile_url,
        "client_id": settings.IAM_APP_CLIENT_ID,
        "code_verifier": verifier,
        "code_challenge": challenge,
        "state": state,
    }


@router.post("/callback")
async def sso_callback(payload: SsoCallbackIn):
    """Exchange a single-use IAM PKCE authorization code for tokens."""
    return await _forward_iam(
        "POST",
        "/oauth/pkce/token",
        json_body={
            "client_id": settings.IAM_APP_CLIENT_ID,
            "code": payload.code,
            "code_verifier": payload.code_verifier,
            "redirect_uri": payload.redirect_uri,
            "device_info": payload.device_info,
        },
    )


@router.post("/refresh")
async def refresh(payload: RefreshIn):
    return await _forward_iam(
        "POST",
        "/auth/refresh",
        json_body={"refresh_token": payload.refresh_token},
    )


@router.post("/logout")
async def logout(request: Request):
    return await _forward_iam(
        "POST",
        "/auth/logout",
        auth_header=request.headers.get("Authorization"),
    )


@router.get("/me")
async def me(request: Request, _current_user: IAMUser = Depends(get_current_user)):
    return await _forward_iam(
        "GET",
        "/auth/me",
        auth_header=request.headers.get("Authorization"),
    )


@router.get("/users/search")
async def search_users(
    request: Request,
    q: str = Query(default="", max_length=100),
    _current_user: IAMUser = Depends(get_current_user),
):
    term = q.strip()
    if len(term) < 2:
        return {"users": []}
    return await _forward_iam(
        "GET",
        "/auth/users/search",
        params={"q": term},
        auth_header=request.headers.get("Authorization"),
    )
