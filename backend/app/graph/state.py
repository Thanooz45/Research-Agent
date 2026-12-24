from __future__ import annotations

from typing import Any, TypedDict


class AgentState(TypedDict, total=False):
    messages: list[dict[str, Any]]
    thread_id: str
    corpus_id: str | None
    enable_mcp: bool
    standalone_query: str
    claims: list[str]
    rag_evidence: list[dict[str, Any]]
    mcp_evidence: list[dict[str, Any]]
    verdicts: list[dict[str, Any]]
    retry_count: int
    max_retries: int
    total_tokens: int
    answer_markdown: str
