"""Provider router with bounded transient retries, multimodal support, and token accounting."""
from __future__ import annotations

import asyncio
import base64
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import settings

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)


class ProviderError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass
class TokenUsage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


@dataclass
class MultimodalPart:
    mime_type: str
    data: bytes


def _gemini_parts(prompt: str, media: list[MultimodalPart] | None = None) -> list[dict[str, Any]]:
    parts: list[dict[str, Any]] = []
    for item in media or []:
        parts.append(
            {
                "inlineData": {
                    "mimeType": item.mime_type,
                    "data": base64.b64encode(item.data).decode("ascii"),
                }
            }
        )
    parts.append({"text": prompt})
    return parts


async def _post(url: str, headers: dict[str, str], body: dict[str, Any]) -> dict[str, Any]:
    timeout = httpx.Timeout(settings.provider_timeout_seconds, connect=min(5, settings.provider_timeout_seconds))
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(url, headers=headers, json=body)
    if response.status_code in (429, 500, 502, 503, 504):
        raise ProviderError("PROVIDER_TRANSIENT", f"Provider returned {response.status_code}")
    if response.status_code in (401, 403):
        raise ProviderError("PROVIDER_AUTH", "Provider authentication failed")
    if response.status_code >= 400:
        raise ProviderError("PROVIDER_REQUEST", f"Provider rejected the request ({response.status_code})")
    return response.json()


def _extract_gemini_usage(payload: dict[str, Any]) -> TokenUsage:
    usage = payload.get("usageMetadata", {}) or {}
    prompt = int(usage.get("promptTokenCount", 0) or 0)
    completion = int(usage.get("candidatesTokenCount", 0) or 0)
    total = int(usage.get("totalTokenCount", 0) or (prompt + completion))
    return TokenUsage(prompt_tokens=prompt, completion_tokens=completion, total_tokens=total)


def _extract_groq_usage(payload: dict[str, Any]) -> TokenUsage:
    usage = payload.get("usage", {}) or {}
    prompt = int(usage.get("prompt_tokens", 0) or 0)
    completion = int(usage.get("completion_tokens", 0) or 0)
    total = int(usage.get("total_tokens", 0) or (prompt + completion))
    return TokenUsage(prompt_tokens=prompt, completion_tokens=completion, total_tokens=total)


async def generate_with_usage(
    prompt: str,
    system: str,
    *,
    media: list[MultimodalPart] | None = None,
    temperature: float = 0.1,
    tools: list[dict[str, Any]] | None = None,
) -> tuple[str, str, TokenUsage, dict[str, Any]]:
    """Return text, model label, TokenUsage, and raw provider metadata."""
    last_provider_error: ProviderError | None = None
    if settings.gemini_api_key:
        for attempt in range(3):
            try:
                body: dict[str, Any] = {
                    "systemInstruction": {"parts": [{"text": system}]},
                    "contents": [{"role": "user", "parts": _gemini_parts(prompt, media)}],
                    "generationConfig": {"temperature": temperature},
                }
                if tools:
                    body["tools"] = tools
                data = await _post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent",
                    {"Content-Type": "application/json", "x-goog-api-key": settings.gemini_api_key},
                    body,
                )
                candidates = data.get("candidates") or [{}]
                parts = candidates[0].get("content", {}).get("parts", [])
                text = "".join(p.get("text", "") for p in parts)
                usage = _extract_gemini_usage(data)
                return text, f"gemini/{settings.gemini_model}", usage, candidates[0]
            except (httpx.TimeoutException, httpx.NetworkError, ProviderError) as exc:
                if not isinstance(exc, ProviderError):
                    last_provider_error = ProviderError("PROVIDER_UNAVAILABLE", "Gemini request failed")
                    break
                if exc.code != "PROVIDER_TRANSIENT":
                    last_provider_error = exc
                    break
                last_provider_error = exc
                if attempt < 2:
                    await asyncio.sleep(0.4 * (2**attempt))

    if settings.groq_api_key and not media and not tools:
        for attempt in range(3):
            try:
                data = await _post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    {"Authorization": f"Bearer {settings.groq_api_key}"},
                    {
                        "model": settings.groq_model,
                        "temperature": temperature,
                        "messages": [
                            {"role": "system", "content": system},
                            {"role": "user", "content": prompt},
                        ],
                    },
                )
                usage = _extract_groq_usage(data)
                return data["choices"][0]["message"]["content"], f"groq/{settings.groq_model}", usage, {}
            except (httpx.TimeoutException, httpx.NetworkError, ProviderError) as exc:
                if not isinstance(exc, ProviderError):
                    last_provider_error = ProviderError("PROVIDER_UNAVAILABLE", "Groq request failed")
                    break
                if exc.code != "PROVIDER_TRANSIENT":
                    last_provider_error = exc
                    break
                last_provider_error = exc
                if attempt < 2:
                    await asyncio.sleep(0.4 * (2**attempt))

    if last_provider_error:
        raise last_provider_error
    raise ProviderError("PROVIDER_UNAVAILABLE", "No configured LLM provider succeeded")


async def generate(prompt: str, system: str) -> tuple[str, str, int]:
    """Return text, model/provider label, and total token count."""
    text, model, usage, _ = await generate_with_usage(prompt, system)
    return text, model, usage.total_tokens


async def generate_stream_with_usage(
    prompt: str,
    system: str,
    emit: Callable[[str], Any],
    *,
    media: list[MultimodalPart] | None = None,
    temperature: float = 0.2,
) -> tuple[str, str, TokenUsage]:
    """Stream response text and return complete answer, model label, and TokenUsage."""
    providers: list[tuple[str, str]] = []
    if settings.gemini_api_key:
        providers.append(("gemini", settings.gemini_model))
    if settings.groq_api_key and not media:
        providers.append(("groq", settings.groq_model))
    if not providers:
        raise ProviderError("PROVIDER_UNAVAILABLE", "No configured LLM provider succeeded")

    last_provider_error: ProviderError | None = None
    for provider, model in providers:
        answer = ""
        usage = TokenUsage()
        try:
            timeout = httpx.Timeout(
                settings.provider_timeout_seconds,
                connect=min(5, settings.provider_timeout_seconds),
            )
            async with httpx.AsyncClient(timeout=timeout) as client:
                if provider == "gemini":
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"
                    body: dict[str, Any] = {
                        "systemInstruction": {"parts": [{"text": system}]},
                        "contents": [{"role": "user", "parts": _gemini_parts(prompt, media)}],
                        "generationConfig": {"temperature": temperature},
                    }
                    async with client.stream(
                        "POST",
                        url,
                        headers={"Content-Type": "application/json", "x-goog-api-key": settings.gemini_api_key},
                        json=body,
                    ) as response:
                        if response.status_code in (429, 500, 502, 503, 504):
                            raise ProviderError("PROVIDER_TRANSIENT", f"Provider returned {response.status_code}")
                        if response.status_code in (401, 403):
                            raise ProviderError("PROVIDER_AUTH", "Provider authentication failed")
                        if response.status_code >= 400:
                            raise ProviderError("PROVIDER_REQUEST", f"Provider rejected the request ({response.status_code})")
                        async for line in response.aiter_lines():
                            if not line.startswith("data:"):
                                continue
                            raw_data = line[5:].strip()
                            if not raw_data:
                                continue
                            packet = json.loads(raw_data)
                            text = "".join(
                                part.get("text", "")
                                for part in packet.get("candidates", [{}])[0].get("content", {}).get("parts", [])
                            )
                            if text:
                                answer += text
                                emit(text)
                            if packet.get("usageMetadata"):
                                usage = _extract_gemini_usage(packet)
                else:
                    body = {
                        "model": model,
                        "temperature": temperature,
                        "stream": True,
                        "stream_options": {"include_usage": True},
                        "messages": [
                            {"role": "system", "content": system},
                            {"role": "user", "content": prompt},
                        ],
                    }
                    async with client.stream(
                        "POST",
                        "https://api.groq.com/openai/v1/chat/completions",
                        headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                        json=body,
                    ) as response:
                        if response.status_code in (429, 500, 502, 503, 504):
                            raise ProviderError("PROVIDER_TRANSIENT", f"Provider returned {response.status_code}")
                        if response.status_code in (401, 403):
                            raise ProviderError("PROVIDER_AUTH", "Provider authentication failed")
                        if response.status_code >= 400:
                            raise ProviderError("PROVIDER_REQUEST", f"Provider rejected the request ({response.status_code})")
                        async for line in response.aiter_lines():
                            if not line.startswith("data:"):
                                continue
                            payload = line[5:].strip()
                            if not payload or payload == "[DONE]":
                                continue
                            packet = json.loads(payload)
                            choices = packet.get("choices", [])
                            if choices:
                                text = choices[0].get("delta", {}).get("content") or ""
                                if text:
                                    answer += text
                                    emit(text)
                            if packet.get("usage"):
                                usage = _extract_groq_usage(packet)
            return answer, f"{provider}/{model}", usage
        except ProviderError as exc:
            if answer:
                raise
            last_provider_error = exc
            continue
        except (httpx.TimeoutException, httpx.NetworkError) as exc:
            if answer:
                raise ProviderError("PROVIDER_TRANSIENT", "Provider stream failed after partial output") from exc
            last_provider_error = ProviderError("PROVIDER_UNAVAILABLE", f"{provider} stream request failed")
            continue
    if last_provider_error:
        raise last_provider_error
    raise ProviderError("PROVIDER_UNAVAILABLE", "No configured LLM provider succeeded")


async def generate_stream(prompt: str, system: str, emit: Callable[[str], Any]) -> tuple[str, str, int]:
    """Stream synthesis text and return complete answer, model label, and total tokens."""
    answer, model, usage = await generate_stream_with_usage(prompt, system, emit)
    return answer, model, usage.total_tokens
