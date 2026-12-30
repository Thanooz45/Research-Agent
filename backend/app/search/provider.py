from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Protocol

import httpx

from app.config import settings
from app.graph.llm_router import ProviderError, generate_with_usage
from app.mcp.client import configured_servers
from app.mcp.client import retrieve as retrieve_mcp
from app.security.ssrf import validate_public_url

log = logging.getLogger("verifylens.search")


class SearchProvider(Protocol):
    name: str

    async def search(self, query: str, max_results: int = 5) -> list[dict]: ...


class TavilySearchProvider:
    name = "tavily"

    async def search(self, query: str, max_results: int = 5) -> list[dict]:
        if not settings.tavily_api_key:
            return []
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                "https://api.tavily.com/search",
                json={
                    "api_key": settings.tavily_api_key,
                    "query": query,
                    "search_depth": "advanced",
                    "max_results": max_results,
                    "include_raw_content": False,
                },
            )
            response.raise_for_status()
            data = response.json()
        now = datetime.now(UTC).isoformat()
        results: list[dict] = []
        for item in data.get("results", [])[:max_results]:
            url = str(item.get("url") or "").strip()
            content = str(item.get("content") or "").strip()
            if not url or not content:
                continue
            try:
                validate_public_url(url)
            except ValueError:
                continue
            results.append(
                {
                    "source_kind": "web",
                    "title": str(item.get("title") or url),
                    "source_url": url,
                    "location_label": "Web",
                    "content": content[:5000],
                    "quote": content[:1200],
                    "retrieved_at": now,
                }
            )
        return results


class GeminiGroundingSearchProvider:
    name = "gemini_grounding"

    async def search(self, query: str, max_results: int = 5) -> list[dict]:
        if not settings.gemini_api_key:
            return []
        text, _model, _usage, candidate = await generate_with_usage(
            f"Search the web and summarize key verifiable facts with sources for: {query}",
            "Use Google Search grounding to retrieve accurate, up-to-date information.",
            temperature=0.1,
            tools=[{"google_search": {}}],
        )
        now = datetime.now(UTC).isoformat()
        meta = candidate.get("groundingMetadata") or {}
        chunks = meta.get("groundingChunks") or []
        supports = meta.get("groundingSupports") or []

        snippets_by_idx: dict[int, list[str]] = {}
        for sup in supports:
            seg = (sup.get("segment") or {}).get("text", "").strip()
            for idx in sup.get("groundingChunkIndices") or []:
                if isinstance(idx, int) and seg:
                    snippets_by_idx.setdefault(idx, []).append(seg)

        results: list[dict] = []
        seen_urls: set[str] = set()
        for idx, chunk in enumerate(chunks):
            web = chunk.get("web") or {}
            url = str(web.get("uri") or "").strip()
            title = str(web.get("title") or url).strip()
            if not url or url in seen_urls:
                continue
            seen_urls.add(url)
            snippet = " ".join(snippets_by_idx.get(idx, [])).strip() or text[:1000]
            if not snippet:
                continue
            results.append(
                {
                    "source_kind": "web",
                    "title": title,
                    "source_url": url,
                    "location_label": "Web",
                    "content": snippet[:5000],
                    "quote": snippet[:1200],
                    "retrieved_at": now,
                }
            )
            if len(results) >= max_results:
                break
        return results


async def search_web_sources(query: str, max_results: int = 5) -> tuple[list[dict], list[str]]:
    """Run configured web search providers (Tavily -> Gemini Google Search grounding -> MCP)."""
    errors: list[str] = []
    results: list[dict] = []

    if settings.tavily_api_key:
        try:
            results = await TavilySearchProvider().search(query, max_results=max_results)
        except (httpx.HTTPError, ValueError) as exc:
            errors.append(f"tavily: {type(exc).__name__}")
            log.warning("Tavily search failed: %s", exc)

    if not results and settings.gemini_api_key:
        try:
            results = await GeminiGroundingSearchProvider().search(query, max_results=max_results)
        except (ProviderError, httpx.HTTPError, ValueError) as exc:
            errors.append(f"gemini_grounding: {type(exc).__name__}")
            log.warning("Gemini search grounding failed: %s", exc)

    if configured_servers():
        mcp_res, mcp_errs = await retrieve_mcp(query)
        results.extend(mcp_res)
        errors.extend(mcp_errs)

    return results[: max_results * 2], errors
