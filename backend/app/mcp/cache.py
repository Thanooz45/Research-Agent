import hashlib
import json

from redis.asyncio import Redis

from app.config import settings


def cache_key(tool_name: str, arguments: dict) -> str:
    canonical=json.dumps(arguments,sort_keys=True,separators=(",",":"))
    return "mcp:"+hashlib.sha256((tool_name+canonical).encode()).hexdigest()

async def cached_call(redis: Redis, tool_name: str, arguments: dict, invoke):
    key=cache_key(tool_name,arguments); value=await redis.get(key)
    if value: return json.loads(value), True
    result=await invoke(tool_name,arguments)
    await redis.set(key,json.dumps(result),ex=settings.mcp_cache_ttl_seconds)
    return result, False
