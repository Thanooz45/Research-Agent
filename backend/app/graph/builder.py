"""Graph control helpers; graph execution is kept independent of provider credentials."""
from __future__ import annotations

from app.graph.state import AgentState


def retry_route(state: AgentState) -> str:
    unverified=any(v.get("status")=="unverified" for v in state.get("verdicts",[]))
    if unverified and state.get("retry_count",0)<state.get("max_retries",0): return "retry"
    return "synthesize"

def initialize(thread_id: str, corpus_id: str|None, enable_mcp: bool, max_retries: int) -> AgentState:
    return {"messages":[],"thread_id":thread_id,"corpus_id":corpus_id,"enable_mcp":enable_mcp,"standalone_query":"","claims":[],"rag_evidence":[],"mcp_evidence":[],"verdicts":[],"retry_count":0,"max_retries":max_retries,"total_tokens":0,"answer_markdown":""}
