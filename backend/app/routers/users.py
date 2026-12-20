import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel

from app.auth import IAMUser, get_current_user
from app.config import settings

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterIn(BaseModel):
    display_name: str = ""
    email: str
    password: str


class LoginIn(BaseModel):
    email: str
    password: str
    device_info: str = "Sketchboard Web"


class RefreshIn(BaseModel):
    refresh_token: str


async def _forward_iam(
    method: str,
    path: str,
    *,
    json_body: dict | None = None,
    auth_header: str | None = None,
) -> dict:
    url = f"{settings.IAM_API_URL.rstrip('/')}{path}"
    headers: dict[str, str] = {}
    if auth_header:
        headers["Authorization"] = auth_header

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.request(method, url, json=json_body, headers=headers)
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


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterIn):
    return await _forward_iam(
        "POST",
        "/auth/register",
        json_body={
            "email": payload.email,
            "password": payload.password,
            "display_name": payload.display_name,
            "org_slug": settings.IAM_ORG_SLUG,
        },
    )


@router.post("/login")
async def login(payload: LoginIn):
    return await _forward_iam(
        "POST",
        "/auth/login",
        json_body={
            "email": payload.email,
            "password": payload.password,
            "org_slug": settings.IAM_ORG_SLUG,
            "client_id": settings.IAM_APP_CLIENT_ID,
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
