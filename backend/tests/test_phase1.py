from __future__ import annotations

import pytest

from app.graph import workflow
from app.graph.router import route_intent
from app.main import _prepare_user_turn
from app.rag.verifier import citation_gate
from app.schemas.contracts import ChatRequest, Citation, ClaimVerdict


def test_citation_gate_rejects_unrelated_quote_from_same_chunk():
    evidence = [
        {
            "chunk_id": "c1",
            "quote": "The cafeteria serves pizza on Fridays. Operating revenue grew 24% year over year to $12M.",
        }
    ]
    unrelated_claim = ClaimVerdict(
        claim_id="claim-1",
        claim="Operating revenue grew 24% year over year.",
        status="supported",
        confidence=0.9,
        rationale="Cited chunk",
        citations=[
            Citation(
                citation_id="1",
                source_kind="rag",
                title="Report.pdf",
                doc_id="doc-1",
                page=1,
                chunk_id="c1",
                quote="The cafeteria serves pizza on Fridays.",
            )
        ],
    )
    gated = citation_gate(unrelated_claim, evidence)
    assert gated.status == "unverified"
    assert not gated.citations


def test_citation_gate_accepts_verbatim_supporting_quote():
    evidence = [
        {
            "chunk_id": "c1",
            "quote": "The cafeteria serves pizza on Fridays. Operating revenue grew 24% year over year to $12M.",
        }
    ]
    valid_claim = ClaimVerdict(
        claim_id="claim-1",
        claim="Operating revenue grew 24% year over year.",
        status="supported",
        confidence=0.92,
        rationale="Directly stated",
        citations=[
            Citation(
                citation_id="1",
                source_kind="rag",
                title="Report.pdf",
                doc_id="doc-1",
                page=1,
                chunk_id="c1",
                quote="Operating revenue grew 24% year over year to $12M.",
            )
        ],
    )
    gated = citation_gate(valid_claim, evidence, llm_confirmed=True)
    assert gated.status == "supported"
    assert len(gated.citations) == 1


@pytest.mark.asyncio
async def test_router_picks_expected_intents(monkeypatch):
    # Pure greeting always goes to chat even with docs attached
    intent, _, _, _ = await route_intent("Hi!", has_docs=True, web_search=False, verify_mode=False)
    assert intent == "chat"

    # Explicit verify toggle always picks verify
    intent, _, _, _ = await route_intent("Summarize this", has_docs=True, web_search=False, verify_mode=True)
    assert intent == "verify"

    # No docs + web_search -> research
    intent, _, _, _ = await route_intent("Latest GDP data", has_docs=False, web_search=True, verify_mode=False)
    assert intent == "research"

    # Mock LLM classifier for summarize / compare / chat-with-docs
    async def fake_generate(prompt, system, **kwargs):
        latest = prompt.split("Latest message:", 1)[-1].split("Return JSON", 1)[0].lower()
        if "write me an email" in latest:
            return '{"intent":"chat","standalone_query":"write me an email"}', "mock", workflow.TokenUsage(10, 5, 15), {}
        if "compare" in latest:
            return '{"intent":"compare","standalone_query":"compare A and B"}', "mock", workflow.TokenUsage(10, 5, 15), {}
        return '{"intent":"summarize","standalone_query":"summarize the report"}', "mock", workflow.TokenUsage(10, 5, 15), {}

    monkeypatch.setattr("app.graph.router.generate_with_usage", fake_generate)

    intent, _, _, _ = await route_intent("write me an email", has_docs=True, web_search=False, verify_mode=False)
    assert intent == "chat"

    intent, _, _, _ = await route_intent("summarize this", has_docs=True, web_search=False, verify_mode=False)
    assert intent == "summarize"

    intent, _, _, _ = await route_intent("compare these two files", has_docs=True, web_search=False, verify_mode=False)
    assert intent == "compare"


def test_prepare_user_turn_deduplicates_retry():
    req = ChatRequest(thread_id="thread-12345678", message="Summarize this", message_id="msg-1")
    history = [{"id": "msg-1", "role": "user", "content": "Summarize this"}]
    updated, mid = _prepare_user_turn(history, req)
    assert len(updated) == 1
    assert mid == "msg-1"

    # Even without matching message_id, identical trailing user turn is reused
    req2 = ChatRequest(thread_id="thread-12345678", message="Summarize this")
    updated2, _ = _prepare_user_turn(history, req2)
    assert len(updated2) == 1

    # Edit slices history from the edited message forward
    history_with_reply = [
        {"id": "m1", "role": "user", "content": "Old question"},
        {"id": "m2", "role": "assistant", "content": "Old answer"},
    ]
    req_edit = ChatRequest(thread_id="thread-12345678", message="Edited question", message_id="m1-new", edit_message_id="m1")
    edited, _ = _prepare_user_turn(history_with_reply, req_edit)
    assert len(edited) == 1
    assert edited[0]["content"] == "Edited question"


@pytest.mark.asyncio
async def test_contradicted_claims_do_not_interrupt_by_default():
    res = await workflow._human_review_node(
        {
            "thread_id": "thread-12345678",
            "require_human_review": False,
            "verdicts": [{"claim_id": "c1", "status": "contradicted", "claim": "X", "confidence": 0.9, "rationale": "Conflict"}],
        }
    )
    assert res["review_decision"] == "approve"


@pytest.mark.asyncio
async def test_large_corpus_summarize_processes_all_sections(monkeypatch):
    chunks = [
        {"chunk_id": f"c{i}", "doc_id": "d1", "page": i, "location_label": f"Page {i}", "title": "Big.pdf", "quote": "Word " * 1200}
        for i in range(1, 10)
    ]
    seen_prompts = []

    async def fake_gen(prompt, system, **kwargs):
        seen_prompts.append(prompt)
        return "Section summary text", "mock/model", workflow.TokenUsage(20, 10, 30), {}

    monkeypatch.setattr(workflow, "generate_with_usage", fake_gen)
    summaries, _model, usage = await workflow._summarize_sections(chunks, "summarize everything")
    assert len(summaries) > 1
    assert len(seen_prompts) == len(summaries)
    assert "Page 9" in summaries[-1]
    assert usage.total_tokens == 30 * len(summaries)
