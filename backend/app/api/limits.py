import time
import uuid

from fastapi import HTTPException, Request

from app.db.postgres import cache


async def enforce_rate_limit(request: Request, tenant: str, route: str, limit: int) -> None:
    now=time.time(); cutoff=now-60
    ip=request.client.host if request.client else "unknown"
    key=f"rate:{route}:{tenant}:{ip}"
    redis=cache()
    async with redis.pipeline(transaction=True) as pipe:
        await pipe.zremrangebyscore(key,0,cutoff)
        await pipe.zadd(key,{f"{now}:{uuid.uuid4().hex}":now})
        await pipe.zcard(key)
        await pipe.expire(key,65)
        result=await pipe.execute()
    count=int(result[2])
    if count>limit:
        raise HTTPException(429,"Rate limit exceeded",headers={"Retry-After":"60"})
