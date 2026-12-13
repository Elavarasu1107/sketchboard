from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import delete, text

import app.database as db_mod
from app.config import settings
from app.models import BoardElement
from app.redis_client import close_redis, get_redis, init_redis
from app.routers import boards, users
from app.ws import manager as ws_manager


async def prune_deleted_elements(older_than_hours: int = 24) -> int:
    """Hard-delete soft-deleted board elements older than the retention window."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=older_than_hours)
    async with db_mod.AsyncSessionLocal() as session:
        result = await session.execute(
            delete(BoardElement).where(
                BoardElement.is_deleted.is_(True),
                BoardElement.updated_at < cutoff,
            )
        )
        await session.commit()
        return result.rowcount or 0


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await db_mod.init_db()
    await prune_deleted_elements()
    await init_redis()
    yield
    await ws_manager.manager.shutdown()
    await close_redis()
    await db_mod.engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.CORS_ORIGINS),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(users.router)
app.include_router(boards.router)
app.include_router(ws_manager.router)


@app.get("/api/health")
async def health():
    db_status = "ok"
    try:
        async with db_mod.AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
    except Exception:
        db_status = "error"

    redis_client = get_redis()
    if not settings.get("REDIS_ENABLED", False):
        redis_status = "disabled"
    elif redis_client is None:
        redis_status = "error"
    else:
        try:
            await redis_client.ping()
            redis_status = "ok"
        except Exception:
            redis_status = "error"

    return {
        "status": "ok" if db_status == "ok" else "degraded",
        "version": "2.0.0",
        "database": db_status,
        "redis": redis_status,
    }
