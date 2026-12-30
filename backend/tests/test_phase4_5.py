from __future__ import annotations

import time

import httpx
import pytest

from app.export.exporter import export_markdown, export_pdf
from app.graph.llm_router import ProviderError, TokenUsage, generate_with_usage
from app.graph.pricing import estimate_cost_usd
from app.search.deep_research import create_research_plan
from app.search.provider import GeminiGroundingSearchProvider
from app.security.auth import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.security.ssrf import validate_public_url


def test_ssrf_blocks_private_and_local_addresses(monkeypatch):
    for bad in [
        "file:///etc/passwd",
        "http://localhost:8000/readyz",
        "http://127.0.0.1:5432/",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/admin",
        "http://192.168.1.10/",
        "http://user:secret@example.com/private",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://service.local/api",
    ]:
        with pytest.raises(ValueError):
            validate_public_url(bad)

    monkeypatch.setattr(
        "app.security.ssrf.socket.getaddrinfo",
        lambda host, port, type=0: [(2, 1, 6, "", ("93.184.216.34", 443))],
    )
    assert validate_public_url("https://example.com/report") == "https://example.com/report"

    monkeypatch.setattr(
        "app.security.ssrf.socket.getaddrinfo",
        lambda host, port, type=0: [(2, 1, 6, "", ("::ffff:10.0.0.5", 443))],
    )
    with pytest.raises(ValueError):
        validate_public_url("https://example.com/report")


def test_password_hashing_and_jwt():
    hashed = hash_password("correct-horse-battery-staple")
    assert verify_password("correct-horse-battery-staple", hashed)
    assert not verify_password("wrong-password", hashed)

    token = create_access_token(
        user_id="user-123",
        email="alice@example.com",
        name="Alice",
        tenant_id="user:user-123",
        ttl_seconds=3600,
    )
    claims = decode_access_token(token)
    assert claims is not None
    assert claims["tenant_id"] == "user:user-123"
    assert claims["email"] == "alice@example.com"

    # Tampered token must fail
    assert decode_access_token(token + "x") is None

    # Expired token must fail
    expired = create_access_token(
        user_id="user-123",
        email="alice@example.com",
        name="Alice",
        tenant_id="user:user-123",
        ttl_seconds=-10,
    )
    assert decode_access_token(expired) is None


def test_cost_estimation():
    cost = estimate_cost_usd("gemini/gemini-2.5-flash", prompt_tokens=10000, completion_tokens=2000)
    assert cost > 0


@pytest.mark.asyncio
async def test_groq_fallback_after_gemini_auth_error(monkeypatch):
    monkeypatch.setattr("app.graph.llm_router.settings.gemini_api_key", "bad-gemini-key")
    monkeypatch.setattr("app.graph.llm_router.settings.groq_api_key", "groq-key")
    calls: list[str] = []

    async def fake_post(url, headers, body):
        calls.append(url)
        if "generativelanguage.googleapis.com" in url:
            raise ProviderError("PROVIDER_AUTH", "Gemini authentication failed")
        return {
            "choices": [{"message": {"content": "Groq fallback answer"}}],
            "usage": {"prompt_tokens": 7, "completion_tokens": 4, "total_tokens": 11},
        }

    monkeypatch.setattr("app.graph.llm_router._post", fake_post)
    answer, model, usage, _metadata = await generate_with_usage("hello", "helpful")

    assert answer == "Groq fallback answer"
    assert model.startswith("groq/")
    assert usage.total_tokens == 11
    assert len(calls) == 2


@pytest.mark.asyncio
async def test_groq_fallback_after_gemini_network_error_without_retries(monkeypatch):
    monkeypatch.setattr("app.graph.llm_router.settings.gemini_api_key", "gemini-key")
    monkeypatch.setattr("app.graph.llm_router.settings.groq_api_key", "groq-key")
    calls: list[str] = []

    async def fake_post(url, headers, body):
        calls.append(url)
        if "generativelanguage.googleapis.com" in url:
            raise httpx.ConnectError("Gemini host unavailable")
        return {
            "choices": [{"message": {"content": "Fast fallback"}}],
            "usage": {"prompt_tokens": 2, "completion_tokens": 2, "total_tokens": 4},
        }

    monkeypatch.setattr("app.graph.llm_router._post", fake_post)
    answer, model, _usage, _metadata = await generate_with_usage("hi", "helpful")

    assert answer == "Fast fallback"
    assert model.startswith("groq/")
    assert len(calls) == 2


def test_export_markdown_and_pdf():
    md_bytes = export_markdown(
        title="Q4 Report",
        content_markdown="Revenue increased **20%** [1].",
        citations=[{"citation_id": "1", "title": "report.pdf", "location_label": "Page 2", "quote": "Revenue rose 20%."}],
        verdicts=[{"status": "supported", "confidence": 0.95, "claim": "Revenue rose 20%", "rationale": "Exact match"}],
    )
    md_text = md_bytes.decode("utf-8")
    assert "# Q4 Report" in md_text
    assert "## Sources" in md_text
    assert "## Claim Verification" in md_text

    pdf_bytes = export_pdf(
        title="Q4 Report",
        content_markdown="# Overview\nRevenue increased **20%** [1].",
        citations=[{"citation_id": "1", "title": "report.pdf", "location_label": "Page 2", "quote": "Revenue rose 20%."}],
        verdicts=[{"status": "supported", "confidence": 0.95, "claim": "Revenue rose 20%", "rationale": "Exact match"}],
    )
    assert pdf_bytes.startswith(b"%PDF-")


@pytest.mark.asyncio
async def test_gemini_grounding_provider_and_plan(monkeypatch):
    monkeypatch.setattr("app.search.provider.settings.gemini_api_key", "test-key")

    async def fake_search(prompt, system, **kwargs):
        return (
            "Summary",
            "gemini/test",
            TokenUsage(50, 20, 70),
            {
                "groundingMetadata": {
                    "groundingChunks": [{"web": {"uri": "https://example.org/data", "title": "Example Data"}}],
                    "groundingSupports": [{"segment": {"text": "Global adoption reached 65%."}, "groundingChunkIndices": [0]}],
                }
            },
        )

    monkeypatch.setattr("app.search.provider.generate_with_usage", fake_search)
    results = await GeminiGroundingSearchProvider().search("adoption rate")
    assert len(results) == 1
    assert results[0]["source_kind"] == "web"
    assert "65%" in results[0]["quote"]

    async def fake_plan(prompt, system, **kwargs):
        return '{"sub_questions": ["Market size in 2025", "Key risks"]}', "gemini/test", TokenUsage(20, 10, 30), {}

    monkeypatch.setattr("app.search.deep_research.generate_with_usage", fake_plan)
    sub_qs, _model, usage = await create_research_plan("Analyze market")
    assert len(sub_qs) == 2
    assert usage.total_tokens == 30
    assert time.time() > 0
