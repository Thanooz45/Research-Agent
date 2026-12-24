from __future__ import annotations

import asyncpg
from redis.asyncio import Redis

from app.config import settings

pool: asyncpg.Pool | None = None
redis: Redis | None = None

async def connect() -> None:
    global pool, redis
    pool = await asyncpg.create_pool(settings.database_url, min_size=1, max_size=10)
    redis = Redis.from_url(settings.redis_url,decode_responses=True)
    await redis.ping()

async def close() -> None:
    global pool, redis
    if pool:
        await pool.close()
        pool = None
    if redis:
        await redis.aclose()
        redis = None

def db() -> asyncpg.Pool:
    if pool is None:
        raise RuntimeError("database pool is not initialized")
    return pool

def cache() -> Redis:
    if redis is None:
        raise RuntimeError("Redis is not initialized")
    return redis
