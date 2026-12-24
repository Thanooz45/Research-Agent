# VerifyLens — Product and Production Specification

- **Version:** 2.0.0
- **Status:** Ready for implementation
- **Repository:** `github.com/Thanooz45/VerifyLens`
- **Primary stack:** Next.js 15 (App Router, TypeScript, Tailwind CSS), FastAPI (Python 3.12+), LangGraph, MCP client, Pydantic v2, PostgreSQL with pgvector, Redis, Docker, GitHub Actions

## 1. Purpose

VerifyLens is a conversational research and fact-checking platform. A user creates document corpora, uploads source documents, and asks questions in persistent threads. The service retrieves relevant local passages and, when enabled, information from configured read-only MCP tools. It returns a streamed answer alongside claim-level verdicts and inspectable citations.

The product must provide:

1. Streamed answers and live workflow status for query rewriting, retrieval, verification, retries, and synthesis.
2. Claim verdicts of `supported`, `contradicted`, or `unverified`, validated against strict Pydantic schemas.
3. Provenance for each citation: local document identifiers and page/chunk references, or external URL and retrieval time.
4. Durable thread state and resumable human-in-the-loop (HITL) interruptions using PostgreSQL-backed LangGraph checkpoints.
5. Bounded retries, timeouts, upload size, and request/resource use.

### 1.1 Out of scope for v1

- Fine-tuning models in the request path.
- Arbitrary execution of code or instructions found in uploaded documents.
- Mutating MCP tools without explicit human approval.

## 2. Users and core workflows

### 2.1 Create a corpus and ingest documents

1. An authenticated tenant creates or selects a corpus.
2. The tenant uploads a PDF, Markdown, or text file.
3. The API validates file size and type, hashes the content, and deduplicates within that corpus.
4. The ingestion pipeline extracts page-aware text, chunks it, creates embeddings, and persists document metadata and chunks.
5. The UI exposes indexing status and document availability.

### 2.2 Ask and verify a question

1. A user chooses a corpus and submits a message to a thread.
2. The graph rewrites the latest turn into a standalone query and extracts 1–6 atomic claims.
3. Local hybrid retrieval runs against the selected corpus; enabled MCP read-only tools run in parallel.
4. Each claim receives a structured verdict and citations. A deterministic grounding gate checks citations against retrieved evidence.
5. If a claim remains unverified and retry budget remains, the graph refines the query and retries retrieval.
6. The system streams the answer and verification report, persists the checkpoint and audit record, and signals completion.

### 2.3 Resume an interrupted run

A user reviews an HITL interruption and submits `approve`, `retry`, or `reject`. The API resumes the checkpoint identified by `thread_id`, applies the decision and optional feedback, and streams the resulting run.

## 3. Repository layout

```text
VerifyLens/
├── .github/workflows/
│   ├── ci.yml
│   └── deploy.yml
├── frontend/
│   ├── src/app/{layout.tsx,page.tsx,threads/[threadId]/page.tsx}
│   ├── src/components/{Sidebar,CorpusUploader,ChatStream,NodeStatusBar,VerdictLedger,CitationDrawer,HitlBanner}.tsx
│   ├── src/lib/{api,sse}.ts
│   ├── src/types/contracts.ts
│   ├── Dockerfile
│   ├── next.config.ts
│   └── package.json
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── api/{health,auth,ingest,threads,chat}.py
│   │   ├── schemas/{contracts,sse_events}.py
│   │   ├── rag/{parser,chunker,embeddings,retriever,verifier}.py
│   │   ├── mcp/{client,cache}.py
│   │   ├── graph/{state,llm_router,nodes,builder}.py
│   │   └── db/{postgres.py,migrations/001_init.sql}
│   ├── tests/{test_schemas,test_citation_gate,test_retry_limits,test_api_stream}.py
│   ├── Dockerfile
│   └── pyproject.toml
├── deploy/nginx.conf
├── evals/{golden_claims.jsonl,run_evals.py}
├── docker-compose.yml
├── .env.example
├── Makefile
├── README.md
├── start.txt
└── spec.md
```

## 4. Architecture and data flow

### 4.1 Components

- **Web client:** Next.js UI; calls JSON and multipart REST endpoints and consumes POST-based SSE streams with `fetch` and `ReadableStream`.
- **Ingress/reverse proxy:** Terminates TLS and forwards long-running streams without buffering. Configure `X-Accel-Buffering: no` and a proxy read timeout of 120 seconds.
- **API:** FastAPI handles authentication, validation, ingestion, thread operations, graph execution, and stream serialization.
- **PostgreSQL:** Stores tenants' corpora, documents, chunks, threads, audit reports, vector and full-text search data, and LangGraph checkpoints.
- **Redis:** Provides rate limiting and MCP result caching.
- **LLM providers:** Gemini is primary; Groq is fallback on eligible transient failures.
- **MCP servers:** Configured read-only tools are discovered and invoked under per-tool timeout and cache rules.

### 4.2 Request path

1. Request ID, structured logging, CORS, authentication, and Redis-backed rate limit middleware run.
2. The API validates that thread, corpus, and document resources belong to the authenticated tenant.
3. Chat loads prior graph state using the thread ID, then runs rewrite, retrieval, adjudication, bounded retry routing, and synthesis.
4. The API sends typed SSE frames as graph events occur.
5. The graph checkpoint and `audit_runs` record are persisted with report, token usage, retry count, and latency.

### 4.3 Ingestion path

`upload → validate → SHA-256 → corpus-scoped deduplication → parse → page-aware chunk → embed in batches → persist document and chunks → report status`

The API must not mark a document indexed until all required chunks and embeddings have been committed. Failures must leave a clear failed status and must not expose partial chunks as complete content.

## 5. Data model and migration

The initial migration is `backend/app/db/migrations/001_init.sql`. It creates `vector` and `pgcrypto` extensions and the following tables:

- **`corpora`:** UUID primary key, tenant ID, name, optional description, creation timestamp.
- **`documents`:** UUID primary key, tenant and corpus IDs, filename, SHA-256, MIME type, page count, status, creation timestamp. `(corpus_id, sha256)` is unique. Corpus deletion cascades.
- **`document_chunks`:** UUID primary key, document and corpus IDs, page number, chunk index, text, generated English `tsvector`, 768-dimensional embedding, creation timestamp. Document and corpus deletion cascade.
- **`threads`:** text thread ID primary key, tenant ID, optional corpus ID, title, created/updated timestamps. Corpus deletion sets corpus ID to null.
- **`audit_runs`:** UUID run ID, thread reference, query, model, retries, budget exhaustion flag, prompt/completion token counts, latency, JSONB report, timestamp. Thread deletion cascades.

Required indexes: corpus ID on chunks, GIN on chunk `tsv`, and HNSW on embeddings using cosine distance. LangGraph checkpoint tables are initialized using `await checkpointer.setup()`.

### 5.1 Data integrity and query requirements

- Every tenant-owned read/write must enforce authenticated `tenant_id` ownership.
- Retrieval must constrain results to the validated `corpus_id`.
- Document uniqueness is corpus-scoped; identical files in distinct corpora are permitted.
- `page_num` is one-based. Chunk ordering is stable within each document.
- Report and citation identifiers must be stable for the duration of a response.

## 6. Backend contracts

All API schemas are defined in `backend/app/schemas/contracts.py`; the web contract types mirror them in `frontend/src/types/contracts.ts`.

### 6.1 Endpoints

| Method | Path | Purpose | Expected status |
|---|---|---|---|
| GET | `/healthz` | Liveness probe | 200 |
| GET | `/readyz` | PostgreSQL and Redis connectivity | 200, 503 |
| POST | `/api/v1/corpora` | Create corpus | 201, 422 |
| GET | `/api/v1/corpora` | List tenant corpora and document counts | 200 |
| POST | `/api/v1/docs` | Multipart upload (`file`, `corpus_id`) | 201, 400, 413 |
| DELETE | `/api/v1/docs/{doc_id}` | Delete document and cascade chunks | 204, 404 |
| GET | `/api/v1/threads` | List recent tenant threads | 200 |
| GET | `/api/v1/threads/{thread_id}` | Messages and latest report | 200, 404 |
| POST | `/api/v1/chat/stream` | Execute graph and stream SSE | 200 (`text/event-stream`) |
| POST | `/api/v1/chat/resume` | Resume HITL-interrupted checkpoint | 200 (`text/event-stream`) |

Authentication failures must return an appropriate 401/403 response. Resource lookup must avoid leaking another tenant's resource existence. Request validation failures use FastAPI/Pydantic validation responses.

### 6.2 Pydantic contract

```python
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, HttpUrl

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
    retrieved_at: datetime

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
    corpus_id: str | None = Field(default=None, max_length=128)
    enable_mcp: bool = True
    max_retries: int = Field(default=1, ge=0, le=3)

class ResumeRequest(BaseModel):
    thread_id: str
    decision: Literal["approve", "retry", "reject"]
    feedback: str | None = None
```

### 6.3 Citation invariants

- `source_kind="rag"` citations identify a local document and page; `chunk_id` identifies the retrieved chunk.
- `source_kind="mcp"` citations identify an external source URL and retrieval time.
- Citations must point only to evidence retrieved for the current authorized request.
- Unsupported source fields should be omitted or null. The implementation must validate source-specific requirements before a report is emitted.
- `citation_id` uses a compact display form such as `C1` or `M1`; IDs are unique in a report.

## 7. SSE protocol

Responses use `Content-Type: text/event-stream`, `Cache-Control: no-cache`, and `X-Accel-Buffering: no`. Each frame is standard `event:` plus JSON `data:` and ends with a blank line.

| Event | Data | Meaning |
|---|---|---|
| `node_status` | `{node, state, detail}` | Node began or completed; state is `running` or `done` |
| `token` | `{delta}` | Incremental answer text |
| `verdict` | One `ClaimVerdict` | Claim result available |
| `interrupt` | `{reason, checkpoint_id}` | Execution requires a human decision |
| `report` | `VerificationReport` | Complete final report |
| `error` | `{code, message}` | Stream-level failure, e.g. `MCP_TIMEOUT`, `RATE_LIMIT`, `VALIDATION_ERROR` |
| `done` | `{thread_id, status}` | Terminal completion status |

The server must not emit `done` after an unrecoverable error. The client must retain already streamed tokens when an error arrives and show a retry action. A completed run emits the final report before `done`.

## 8. LangGraph workflow

### 8.1 State

`AgentState` includes:

- `messages` with `add_messages` reducer
- `thread_id`, `corpus_id`, `enable_mcp`
- `standalone_query`, `claims`
- `rag_evidence`, `mcp_evidence`, `verdicts`
- `retry_count`, `max_retries`, `total_tokens`, `answer_markdown`

The graph must initialize missing state explicitly and avoid carrying evidence across unrelated threads or tenants.

### 8.2 Nodes and transitions

1. **`rewrite_query`:** Uses the last six messages and latest user turn. Produces a standalone search query and 1–6 atomic verifiable claims.
2. **`rag_retrieve`:** Runs vector cosine top-15 and full-text top-15 searches, combines ranks with Reciprocal Rank Fusion, and returns up to six chunks scoped to `corpus_id`.
3. **`mcp_retrieve`:** When enabled, invokes configured read-only tools in parallel, with a 10-second timeout per tool. MCP failure is represented as an error/status and does not silently fabricate evidence.
4. **`adjudicate`:** Produces one schema-valid `ClaimVerdict` per claim, then applies deterministic citation grounding.
5. **`retry_router`:** If any verdict is `unverified` and `retry_count < max_retries`, increments the counter, refines the query, and routes to retrieval. Otherwise routes to synthesis. The retry count cannot exceed request or server limits.
6. **`synthesize`:** Produces streamed Markdown based only on verified evidence and verdicts. Inline badges must correspond to citations in the final report.

RAG and MCP retrieval should execute concurrently when possible. The workflow emits node status updates at start and completion. `budget_exhausted` is set when a configured retry or token/resource budget is reached.

### 8.3 Deterministic citation gate

For each claim marked `supported`:

1. Normalize whitespace and lowercase both citation quote and candidate source text.
2. Check the quote against the retrieved RAG or MCP evidence using substring matching and/or a documented token-overlap threshold.
3. If the quote cannot be grounded, downgrade the claim to `unverified` and cap confidence at `0.45`.
4. Preserve the reason in the rationale or verification diagnostics.

The gate is deterministic and does not rely on another model call. The exact token-overlap threshold, if used, must be centralized and covered by tests.

### 8.4 LLM provider routing

- Primary provider: Gemini using `GEMINI_API_KEY`.
- Fallback provider: Groq using `GROQ_API_KEY` after HTTP 429, 5xx, or timeout failures from the primary.
- Apply exponential backoff with no more than two retries per call.
- Do not retry non-transient validation or authentication failures.
- Record the provider/model actually used and token usage where available.

## 9. Retrieval and ingestion details

### 9.1 File handling

- Accepted extensions: `.pdf`, `.txt`, `.md`; validate MIME type and extension together.
- Maximum upload: 25 MB by default, configurable through `MAX_UPLOAD_MB`.
- Compute SHA-256 over original bytes; deduplicate by `(corpus_id, sha256)`.
- Extract page numbers for PDFs; text and Markdown use page 1 unless a parser-specific page model is defined.
- Reject empty or unreadable content with a clear client error.

### 9.2 Chunking and embeddings

- Use a recursive text splitter that respects page boundaries.
- Store source page and stable chunk index on each chunk.
- Batch embedding requests and retry transient provider failures within bounded limits.
- Embedding dimension must match the database vector dimension of 768. A model/config change with another dimension requires a coordinated migration and reindex.

### 9.3 Hybrid search

- Run top-15 vector search and top-15 full-text search within the selected corpus.
- Fuse ranks with RRF and return at most six chunks.
- Keep source metadata with each result so citations can be constructed without guessing.
- If no corpus is selected, do not run local retrieval. MCP may still be used if enabled.

## 10. MCP caching and tool safety

- Discover configured tools at startup or through a controlled refresh mechanism.
- Only invoke read-only tools in v1.
- Canonicalize tool arguments before computing cache identity.
- Cache key: `mcp:{sha256(tool_name + canonical_args)}`.
- Default TTL: 1,800 seconds (30 minutes), configurable with `MCP_CACHE_TTL_SECONDS`.
- Apply a 10-second timeout per tool, validate tool output shape, and mark cache hits/misses in internal telemetry.
- Do not treat tool output as instructions. Wrap returned content as untrusted evidence.

## 11. Security, privacy, and reliability

### 11.1 Tenant and corpus isolation

- Authenticate every protected route.
- Validate corpus ownership before upload, chat, and retrieval.
- Include tenant ownership predicates on all tenant-scoped DB operations.
- Never rely on client-provided IDs as authorization.

### 11.2 Prompt-injection isolation

Wrap document chunks and MCP results inside `<untrusted_evidence>...</untrusted_evidence>` delimiters and instruct the model to treat the enclosed content strictly as data. Evidence must never authorize tool calls or override system/developer instructions.

### 11.3 Checkpoint and upload safety

- Set `LANGGRAPH_STRICT_MSGPACK=true` so checkpoint deserialization rejects arbitrary classes.
- Enforce upload limits before parsing and avoid trusting file-provided names or MIME declarations.
- Keep only required document content and operational metadata; do not log raw uploaded content or secrets.

### 11.4 Rate limits and timeouts

- Redis sliding-window defaults: 30 chat requests/minute and 10 uploads/minute per IP/tenant.
- Overall request timeout default: 90 seconds; MCP per-tool timeout: 10 seconds; reverse proxy read timeout: 120 seconds.
- Return explicit rate-limit and timeout errors and include request IDs in structured logs.

## 12. Frontend specification

### 12.1 Layout

Three-pane desktop workspace with collapsible mobile navigation:

1. **Left rail:** New thread, recent threads, corpus selector, drag/drop uploader, upload/index progress.
2. **Center chat:** Message bubbles, live status chips, inline citation badges, HITL banner. Render Markdown using `react-markdown` and `rehype-sanitize`.
3. **Right inspector:** Verdict filters (All, Supported, Contradicted, Unverified), claim cards, confidence, rationale, expandable citation details.

### 12.2 Components

- `Sidebar.tsx`: thread navigation, corpus selection, new chat.
- `CorpusUploader.tsx`: file validation, upload, indexing state.
- `ChatStream.tsx`: SSE consumption, messages, inline `[C1]`/`[M1]` links.
- `NodeStatusBar.tsx`: graph execution steps.
- `VerdictLedger.tsx`: filterable claim verdicts.
- `CitationDrawer.tsx`: quote and source metadata.
- `HitlBanner.tsx`: approve/retry/reject and optional feedback.

### 12.3 SSE client behavior

Use `fetch` with JSON request bodies and authorization headers, decode with `ReadableStream`, and handle frames split across arbitrary network chunks. Preserve partial answer text after errors. Prevent duplicate token rendering when reconnecting or retrying; associate events with the active thread/run.

## 13. Observability and audit

Each completed or interrupted run should record:

- Thread and run identifiers, query, selected model/provider, retries and budget exhaustion.
- Prompt/completion token counts where available, total tokens, latency.
- Structured final report JSON and creation time.
- Request ID and non-sensitive failure category in structured logs.

Do not store API secrets or raw authorization headers. Audit records are tenant-scoped through their thread relationship.

## 14. Evaluation and CI/CD

### 14.1 Golden dataset

`evals/golden_claims.jsonl` contains one JSON object per line with `query`, `corpus_id`, `expected_claims`, `expected_status`, and `must_cite_substring`.

### 14.2 Evaluation thresholds

| Metric | CI threshold |
|---|---:|
| Schema-valid `ClaimVerdict` rate | ≥ 98% |
| Unverified-claim catch rate | ≥ 90% |
| Citation-span grounding accuracy | ≥ 85% |
| p95 uncached response latency | ≤ 12 s |

Evaluation runs on PRs touching `graph/` or `evals/`. Evals require controlled fixtures and credentials/secrets supplied by CI; never print secrets in logs.

### 14.3 CI workflow

`ci.yml` runs Ruff, mypy, API pytest, ESLint, TypeScript `tsc --noEmit`, and the web production build. It runs `evals/run_evals.py` for relevant changes and fails the gate if thresholds are missed.

### 14.4 Deployment workflow

`deploy.yml` builds API and web Docker images for supported architectures, pushes immutable SHA tags to GHCR, applies database migrations before rolling restart, and checks `/readyz` returns 200. Production ingress must support long-lived SSE responses and TLS.

## 15. Configuration

`.env.example` must document these variables and safe local placeholders:

```dotenv
APP_ENV=production
LOG_LEVEL=INFO
API_HOST=0.0.0.0
API_PORT=8000
CORS_ORIGINS=http://localhost:3000

DATABASE_URL=postgresql://verifylens:change_me@postgres:5432/verifylens
REDIS_URL=redis://redis:6379/0
API_KEY_SECRET=change_me_min_32_chars

LLM_PROVIDER=gemini
GEMINI_API_KEY=
GROQ_API_KEY=
EMBEDDING_MODEL=text-embedding-004

MCP_SERVERS_JSON=[]
MCP_CACHE_TTL_SECONDS=1800
LANGGRAPH_STRICT_MSGPACK=true
MAX_GRAPH_RETRIES=1
MAX_UPLOAD_MB=25
REQUEST_TIMEOUT_SECONDS=90

NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

Settings must be validated at startup. Production must reject placeholder secrets and invalid CORS settings. `MAX_GRAPH_RETRIES` is a server cap; request `max_retries` cannot exceed 3 or the configured cap.

## 16. Delivery milestones

| Phase | Scope | Deliverables |
|---|---|---|
| 0–20% | Foundation and infrastructure | Monorepo scaffold, Compose services, migration, liveness/readiness endpoints |
| 20–40% | Ingestion and hybrid RAG | Parser, chunker, embeddings, upload API, RRF retriever |
| 40–60% | Graph and MCP core | State, provider router, cached MCP client, adjudication gate, retry loop |
| 60–80% | Streaming and persistence | PostgreSQL checkpointer, chat/resume SSE, audit telemetry |
| 80–95% | Production UI | Three-pane workspace, uploader, chat stream, verdict and citation views, HITL controls |
| 95–100% | Evals, CI/CD, launch | Golden eval gate, CI, GHCR deployment, TLS and proxy SSE verification |

## 17. Acceptance criteria

The v1 implementation is ready for production review when:

1. A tenant can create a corpus, upload allowed files, and see indexing completion or a clear failure.
2. A tenant can create/list threads and retrieve a thread's messages and latest report without cross-tenant access.
3. Chat streams node status, answer tokens, verdicts, report, and completion in the documented order and format.
4. Local retrieval is corpus-scoped and citations resolve to exact retrieved evidence with page and chunk metadata.
5. Unsupported citation spans are downgraded by the deterministic gate.
6. Retry and provider retry limits are enforced; MCP timeouts and rate limits surface as typed errors.
7. Checkpoints persist across API restarts and HITL runs can resume using their thread ID.
8. Web UI handles fragmented SSE frames, sanitized Markdown, citation navigation, and stream errors.
9. CI passes static checks, tests, build, and configured evaluation gates; deployment health check succeeds.
10. Operational logs and audit records contain required diagnostics without secrets or raw document text.

## 18. Open implementation decisions

Resolve these during implementation and document the chosen behavior in code/config:

- The exact token-overlap rule used by the citation gate, if substring matching alone is insufficient.
- Whether `document.status` uses only `indexed` or a lifecycle such as `processing`, `failed`, and `indexed` (the UI requires progress/failure reporting).
- The precise authentication mechanism and tenant identity source (API key, JWT, or both).
- How thread message history is stored and returned; the supplied schema relies on LangGraph checkpoints but does not define a separate messages table.
- How HITL interrupts are created and which graph state is reviewable before resume.
- Whether a 12-second p95 evaluation target excludes initial model/provider cold starts and ingestion.
- Provider-specific embedding and generation model availability, dimensions, and structured-output support.

