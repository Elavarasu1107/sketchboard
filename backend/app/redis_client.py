import logging

import redis.asyncio as aioredis

from app.config import settings

logger = logging.getLogger(__name__)

_redis_client: aioredis.Redis | None = None


async def init_redis() -> aioredis.Redis | None:
    """Initialize the shared async Redis client if enabled in settings."""
    global _redis_client
    if not settings.get("REDIS_ENABLED", False):
        _redis_client = None
        return None

    redis_url = settings.get("REDIS_URL", None)
    if not redis_url:
        _redis_client = None
        return None

    client = aioredis.from_url(redis_url, decode_responses=True)
    try:
        await client.ping()
        _redis_client = client
        logger.info("Connected to Redis")
    except Exception as exc:
        logger.warning("Redis unavailable, continuing without Redis pub/sub: %s", exc)
        await client.aclose()
        _redis_client = None
    return _redis_client


async def close_redis() -> None:
    """Close the shared async Redis client on shutdown."""
    global _redis_client
    if _redis_client is not None:
        await _redis_client.aclose()
        _redis_client = None


def get_redis() -> aioredis.Redis | None:
    """Return the active async Redis client, or None if disabled/unavailable."""
    return _redis_client
