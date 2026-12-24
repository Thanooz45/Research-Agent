from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl, model_validator

SourceKind = Literal["rag", "mcp"]
VerdictStatus = Literal["supported", "contradicted", "unverified"]

class Citation(BaseModel):
    citation_id: str
    source_kind: SourceKind
    title: str
    doc_id: str | None = None
    page: int | None = Field(default=None, ge=1)
    chunk_id: str | None = None
    source_url: HttpUrl | None = None
    quote: str = Field(min_length=1, max_length=1200)
    retrieved_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

    @model_validator(mode="after")
    def source_fields(self):
        if self.source_kind == "rag" and not (self.doc_id and self.page and self.chunk_id):
            raise ValueError("RAG citations require doc_id, page, and chunk_id")
        if self.source_kind == "mcp" and not self.source_url:
            raise ValueError("MCP citations require source_url")
        return self

class ClaimVerdict(BaseModel):
    claim_id: str
    claim: str
    status: VerdictStatus
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str
    citations: list[Citation] = Field(default_factory=list)

class VerificationReport(BaseModel):
    thread_id: str
    query: str
    answer_markdown: str
    verdicts: list[ClaimVerdict]
    retries_used: int = Field(ge=0)
    budget_exhausted: bool = False
    total_tokens: int = Field(ge=0, default=0)
    latency_ms: int = Field(ge=0, default=0)

class ChatRequest(BaseModel):
    thread_id: str = Field(min_length=8, max_length=128)
    message: str = Field(min_length=1, max_length=8000)
    corpus_id: UUID | None = None
    enable_mcp: bool = True
    max_retries: int = Field(default=1, ge=0, le=3)

class ResumeRequest(BaseModel):
    thread_id: str = Field(min_length=8,max_length=128)
    decision: Literal["approve", "retry", "reject"]
    feedback: str | None = Field(default=None,max_length=2000)

class CorpusCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None,max_length=2000)


class ThreadUpdate(BaseModel):
    corpus_id: UUID | None
