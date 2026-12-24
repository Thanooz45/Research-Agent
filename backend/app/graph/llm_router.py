"""Small provider router with bounded transient retries and no credential logging."""
import asyncio
import json
import logging

import httpx

from app.config import settings

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

class ProviderError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message); self.code=code

async def _post(url: str, headers: dict[str,str], body: dict) -> dict:
    async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
        response=await client.post(url,headers=headers,json=body)
    if response.status_code in (429,500,502,503,504): raise ProviderError("PROVIDER_TRANSIENT",f"Provider returned {response.status_code}")
    if response.status_code in (401,403): raise ProviderError("PROVIDER_AUTH","Provider authentication failed")
    if response.status_code>=400: raise ProviderError("PROVIDER_REQUEST",f"Provider rejected the request ({response.status_code})")
    return response.json()

async def generate(prompt: str, system: str) -> tuple[str,str,int]:
    """Return text, model/provider label, and approximate token count."""
    failures=[]
    if settings.gemini_api_key:
        for attempt in range(3):
            try:
                data=await _post(f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",{"Content-Type":"application/json","x-goog-api-key":settings.gemini_api_key},{"systemInstruction":{"parts":[{"text":system}]},"contents":[{"role":"user","parts":[{"text":prompt}]}],"generationConfig":{"temperature":0.1}})
                text="".join(p.get("text","") for p in data["candidates"][0]["content"]["parts"])
                usage=data.get("usageMetadata",{}); count=usage.get("totalTokenCount",0)
                return text,f"gemini/{settings.gemini_model}",count
            except (httpx.TimeoutException,httpx.NetworkError,ProviderError) as exc:
                if isinstance(exc,ProviderError) and exc.code!="PROVIDER_TRANSIENT": raise
                failures.append(exc)
                if attempt<2: await asyncio.sleep(.4*(2**attempt))
    if settings.groq_api_key:
        for attempt in range(3):
            try:
                data=await _post("https://api.groq.com/openai/v1/chat/completions",{"Authorization":f"Bearer {settings.groq_api_key}"},{"model":settings.groq_model,"temperature":0.1,"messages":[{"role":"system","content":system},{"role":"user","content":prompt}]})
                usage=data.get("usage",{}); count=usage.get("total_tokens",0)
                return data["choices"][0]["message"]["content"],f"groq/{settings.groq_model}",count
            except (httpx.TimeoutException,httpx.NetworkError,ProviderError) as exc:
                if isinstance(exc,ProviderError) and exc.code!="PROVIDER_TRANSIENT": raise
                failures.append(exc)
                if attempt<2: await asyncio.sleep(.4*(2**attempt))
    raise ProviderError("PROVIDER_UNAVAILABLE","No configured LLM provider succeeded")

async def generate_stream(prompt:str,system:str,emit)->tuple[str,str,int]:
    """Stream synthesis text and return the complete answer and provider accounting."""
    providers=[]
    if settings.gemini_api_key: providers.append(("gemini",settings.gemini_model))
    if settings.groq_api_key: providers.append(("groq",settings.groq_model))
    if not providers: raise ProviderError("PROVIDER_UNAVAILABLE","No configured LLM provider succeeded")
    for provider,model in providers:
        answer=""; tokens=0
        try:
            async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
                body: dict[str, object]
                if provider=="gemini":
                    url=f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"
                    body={"systemInstruction":{"parts":[{"text":system}]},"contents":[{"role":"user","parts":[{"text":prompt}]}],"generationConfig":{"temperature":0.1}}
                    async with client.stream("POST",url,headers={"Content-Type":"application/json","x-goog-api-key":settings.gemini_api_key},json=body) as response:
                        if response.status_code in (429,500,502,503,504): raise ProviderError("PROVIDER_TRANSIENT",f"Provider returned {response.status_code}")
                        if response.status_code in (401,403): raise ProviderError("PROVIDER_AUTH","Provider authentication failed")
                        if response.status_code>=400: raise ProviderError("PROVIDER_REQUEST",f"Provider rejected the request ({response.status_code})")
                        async for line in response.aiter_lines():
                            if not line.startswith("data:"): continue
                            packet=json.loads(line[5:].strip()); text="".join(part.get("text","") for part in packet.get("candidates",[{}])[0].get("content",{}).get("parts",[]))
                            if text: answer+=text; emit(text)
                            tokens=packet.get("usageMetadata",{}).get("totalTokenCount",tokens)
                else:
                    body={"model":model,"temperature":0.1,"stream":True,"stream_options":{"include_usage":True},"messages":[{"role":"system","content":system},{"role":"user","content":prompt}]}
                    async with client.stream("POST","https://api.groq.com/openai/v1/chat/completions",headers={"Authorization":f"Bearer {settings.groq_api_key}"},json=body) as response:
                        if response.status_code in (429,500,502,503,504): raise ProviderError("PROVIDER_TRANSIENT",f"Provider returned {response.status_code}")
                        if response.status_code in (401,403): raise ProviderError("PROVIDER_AUTH","Provider authentication failed")
                        if response.status_code>=400: raise ProviderError("PROVIDER_REQUEST",f"Provider rejected the request ({response.status_code})")
                        async for line in response.aiter_lines():
                            if not line.startswith("data:"): continue
                            payload=line[5:].strip()
                            if payload=="[DONE]": continue
                            packet=json.loads(payload); choices=packet.get("choices",[])
                            if choices:
                                text=choices[0].get("delta",{}).get("content") or ""
                                if text: answer+=text; emit(text)
                            tokens=packet.get("usage",{}).get("total_tokens",tokens)
            return answer,f"{provider}/{model}",tokens
        except ProviderError as exc:
            # Once text has reached the client, retrying a different stream would duplicate content.
            if answer or exc.code!="PROVIDER_TRANSIENT": raise
            continue
        except (httpx.TimeoutException,httpx.NetworkError) as exc:
            if answer: raise ProviderError("PROVIDER_TRANSIENT","Provider stream failed after partial output") from exc
            continue
    raise ProviderError("PROVIDER_UNAVAILABLE","No configured LLM provider succeeded")
