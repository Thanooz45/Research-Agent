import asyncio
import json
import logging
from datetime import UTC, datetime

import httpx
from pydantic import AnyHttpUrl, TypeAdapter, ValidationError

from app.config import settings
from app.db.postgres import cache
from app.security.ssrf import validate_public_url

log=logging.getLogger("verifylens.mcp")
_url_adapter=TypeAdapter(AnyHttpUrl)

def configured_servers()->list[dict]:
    try: value=json.loads(settings.mcp_servers_json)
    except json.JSONDecodeError as exc: raise ValueError("MCP_SERVERS_JSON must be valid JSON") from exc
    if not isinstance(value,list): raise TypeError("MCP_SERVERS_JSON must be a list")
    if sum(len(server.get("tools",[])) for server in value if isinstance(server,dict))>32: raise ValueError("At most 32 MCP tools may be configured")
    for server in value:
        if not isinstance(server,dict) or not server.get("url") or not isinstance(server.get("allowed_tools",[]),list) or not isinstance(server.get("tools",[]),list):
            raise ValueError("Each MCP server requires url and allowed_tools")
        _url_adapter.validate_python(server["url"])
        timeout=float(server.get("timeout_seconds",10))
        if not 0<timeout<=10: raise ValueError("MCP tool timeout must be between 0 and 10 seconds")
        approved=server.get("allowed_tools",[])
        if any(not isinstance(name,str) or not name for name in approved): raise ValueError("allowed_tools must contain non-empty names")
        for tool in server.get("tools",[]):
            if not isinstance(tool,dict) or tool.get("name") not in approved or not isinstance(tool.get("arguments",{"query":"$QUERY"}),dict):
                raise ValueError("MCP tool entries must be approved and have an argument object")
    return value

def _decode(response:httpx.Response)->dict:
    if "text/event-stream" in response.headers.get("content-type",""):
        data="\n".join(line[5:].strip() for line in response.text.splitlines() if line.startswith("data:"))
        return json.loads(data)
    return response.json()

async def _rpc(url:str, method:str, params:dict, timeout:float)->dict:
    async with httpx.AsyncClient(timeout=timeout) as client:
        headers={"Accept":"application/json, text/event-stream","Content-Type":"application/json"}
        init=await client.post(url,headers=headers,json={"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"VerifyLens","version":"0.1.0"}}})
        init.raise_for_status(); session=init.headers.get("mcp-session-id")
        if session: headers["Mcp-Session-Id"]=session
        headers["MCP-Protocol-Version"]="2024-11-05"
        await client.post(url,headers=headers,json={"jsonrpc":"2.0","method":"notifications/initialized","params":{}})
        listing=await client.post(url,headers=headers,json={"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}})
        listing.raise_for_status(); available=_decode(listing).get("result",{}).get("tools",[])
        if not any(tool.get("name")==params.get("name") for tool in available): raise ValueError("Configured MCP tool was not discovered")
        response=await client.post(url,headers=headers,json={"jsonrpc":"2.0","id":2,"method":method,"params":params})
        response.raise_for_status()
        return _decode(response)

async def retrieve(query:str)->tuple[list[dict],list[str]]:
    servers=configured_servers(); errors=[]
    async def one(server:dict,tool:dict):
        timeout=min(10,float(server.get("timeout_seconds",10)))
        name=tool["name"]
        if name not in server.get("allowed_tools",[]): return [],[]
        arguments=tool.get("arguments",{"query":query})
        arguments={k:(v.replace("$QUERY",query) if isinstance(v,str) else v) for k,v in arguments.items()}
        params={"name":name,"arguments":arguments}
        canonical=json.dumps(params,sort_keys=True,separators=(",",":"))
        import hashlib
        key="mcp:"+hashlib.sha256((name+canonical).encode()).hexdigest()
        redis=cache(); cached=await redis.get(key)
        try:
            if cached: result=json.loads(cached)
            else:
                packet=await asyncio.wait_for(_rpc(server["url"],"tools/call",params,timeout),timeout=timeout)
                result=packet.get("result",{}); await redis.set(key,json.dumps(result),ex=settings.mcp_cache_ttl_seconds)
            log.debug("MCP cache %s tool=%s", "hit" if cached else "miss", name)
            structured=result.get("structuredContent") or {}
            items=structured.get("results",[]) if isinstance(structured,dict) else []
            if not items:
                for part in result.get("content",[]):
                    if part.get("type")=="text":
                        try:
                            parsed=json.loads(part.get("text","")); items.extend(parsed if isinstance(parsed,list) else [parsed])
                        except json.JSONDecodeError: continue
            evidence=[]
            for item in items:
                if not isinstance(item,dict): continue
                url=item.get("url") or item.get("source_url"); text=item.get("text") or item.get("content") or item.get("snippet")
                if not url or not text: continue
                _url_adapter.validate_python(url)
                validate_public_url(str(url))
                evidence.append({"source_kind":"mcp","title":str(item.get("title") or url),"source_url":str(url),"content":str(text)[:10000],"retrieved_at":datetime.now(UTC).isoformat()})
            return evidence,[]
        except (TimeoutError, httpx.HTTPError, ValueError, ValidationError, KeyError) as exc:
            return [],[f"{server.get('name',server['url'])}/{name}: {type(exc).__name__}"]
    tasks=[]
    for server in servers:
        for tool in server.get("tools",[]):
            tasks.append(one(server,tool))
    values=await asyncio.gather(*tasks) if tasks else []
    for evidence,errs in values:
        errors.extend(errs)
    return [item for evidence,_ in values for item in evidence],errors
