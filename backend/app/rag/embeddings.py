import asyncio
import math

import httpx

from app.config import settings
from app.graph.llm_router import ProviderError


async def embed(texts: list[str],task_type:str="RETRIEVAL_QUERY") -> list[list[float]]:
    if not settings.gemini_api_key:
        raise ProviderError("EMBEDDING_UNAVAILABLE","GEMINI_API_KEY is required for vector embeddings")
    vectors: list[list[float]] = []
    async with httpx.AsyncClient(timeout=settings.request_timeout_seconds) as client:
        for start in range(0,len(texts),100):
            batch=texts[start:start+100]
            body={"requests":[{"model":f"models/{settings.embedding_model}","content":{"parts":[{"text":text}]},"taskType":task_type,"outputDimensionality":768} for text in batch]}
            response=None
            for attempt in range(3):
                try:
                    response=await client.post(f"https://generativelanguage.googleapis.com/v1beta/models/{settings.embedding_model}:batchEmbedContents?key={settings.gemini_api_key}",json=body)
                    if response.status_code in (429,500,502,503,504) and attempt<2:
                        await asyncio.sleep(.4*(2**attempt)); continue
                    break
                except (httpx.TimeoutException,httpx.NetworkError):
                    if attempt==2: raise ProviderError("EMBEDDING_FAILED","Embedding provider timed out")
                    await asyncio.sleep(.4*(2**attempt))
            if response is None or response.status_code>=400: raise ProviderError("EMBEDDING_FAILED",f"Embedding provider returned {response.status_code if response else 'no response'}")
            vectors.extend(item["values"] for item in response.json().get("embeddings",[]))
    if any(len(vector)!=768 for vector in vectors): raise ProviderError("EMBEDDING_DIMENSION","Embedding provider did not return 768 dimensions")
    normalized=[]
    for vector in vectors:
        magnitude=math.sqrt(sum(float(x)*float(x) for x in vector))
        if not magnitude: raise ProviderError("EMBEDDING_INVALID","Embedding provider returned an empty vector")
        normalized.append([float(x)/magnitude for x in vector])
    vectors=normalized
    return vectors
