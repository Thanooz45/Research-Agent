from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl, model_validator

SourceKind = Literal["rag", "mcp", "web"]
VerdictStatus = Literal["supported", "contradicted", "unverified"]
RouterIntent = Literal["chat", "doc_qa", "summarize", "compare", "research", "verify"]


class Citation(BaseModel):
    citation_id: str
    source_kind: SourceKind
    title: str
    doc_id: str | None = None
    page: int | None = Field(default=None, ge=1)
    location_label: str | None = None
    chunk_id: str | None = None
    source_url: HttpUrl | None = None
    quote: str = Field(min_length=1, max_length=1200)
    retrieved_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

    @model_validator(mode="after")
    def source_fields(self):
        if self.source_kind == "rag" and not (self.doc_id and self.page and self.chunk_id):
            raise ValueError("RAG citations require doc_id, page, and chunk_id")
        if self.source_kind in ("mcp", "web") and not self.source_url:
            raise ValueError("Web and MCP citations require source_url")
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
    intent: RouterIntent = "doc_qa"
    general_knowledge: bool = False
    citations: list[Citation] = Field(default_factory=list)
    verdicts: list[ClaimVerdict] = Field(default_factory=list)
    retries_used: int = Field(ge=0, default=0)
    budget_exhausted: bool = False
    prompt_tokens: int = Field(ge=0, default=0)
    completion_tokens: int = Field(ge=0, default=0)
    total_tokens: int = Field(ge=0, default=0)
    estimated_cost_usd: float = Field(ge=0.0, default=0.0)
    latency_ms: int = Field(ge=0, default=0)


class ChatRequest(BaseModel):
    thread_id: str = Field(min_length=8, max_length=128)
    message: str = Field(default="", max_length=8000)
    corpus_id: UUID | None = None
    mode: Literal["auto", "chat", "research", "verify", "deep_research"] = "auto"
    enable_mcp: bool = False
    web_search: bool = False
    verify_mode: bool = False
    require_human_review: bool = False
    max_retries: int = Field(default=1, ge=0, le=3)
    message_id: str | None = Field(default=None, max_length=128)
    edit_message_id: str | None = Field(default=None, max_length=128)
    attachment_ids: list[UUID] = Field(default_factory=list)
    research_plan: list[str] | None = None

    @model_validator(mode="after")
    def require_message_or_attachments(self):
        if not self.message.strip() and not self.attachment_ids:
            raise ValueError("Provide a message or attach at least one file.")
        return self


class ResumeRequest(BaseModel):
    thread_id: str = Field(min_length=8, max_length=128)
    decision: Literal["approve", "retry", "reject"]
    feedback: str | None = Field(default=None, max_length=2000)


class CorpusCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)


class ThreadUpdate(BaseModel):
    corpus_id: UUID | None = None
    title: str | None = Field(default=None, min_length=1, max_length=200)
    pinned: bool | None = None
    archived: bool | None = None


class MessageFeedbackRequest(BaseModel):
    feedback: Literal["up", "down"] | None = None


class AuthRegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=6, max_length=200)


class AuthLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)


class DeepResearchPlanRequest(BaseModel):
    thread_id: str = Field(min_length=8, max_length=128)
    query: str = Field(min_length=1, max_length=4000)
    corpus_id: UUID | None = None


class ExportRequest(BaseModel):
    title: str = Field(default="VerifyLens Report", max_length=240)
    content_markdown: str = Field(min_length=1, max_length=200000)
    citations: list[dict] = Field(default_factory=list)
    verdicts: list[dict] = Field(default_factory=list)
    format: Literal["md", "pdf"] = "md"
