# VerifyLens

VerifyLens is a conversational AI workspace with two modes: general chat for natural back-and-forth, and evidence-grounded research when you select a source collection. Research replies include a claim ledger with verdicts and citations.

**Live app:** [airesearchagent-dun.vercel.app](https://airesearchagent-dun.vercel.app/)

**API health:** [health check](https://research-agent-cun7.onrender.com/healthz) · [readiness check](https://research-agent-cun7.onrender.com/readyz)

The app includes a React + Vite web client, a FastAPI API, a PostgreSQL database with pgvector, Redis, Gemini embeddings, Gemini/Groq generation, and an optional read-only MCP search integration.

## What you can do

- Create source collections (corpora) and upload PDF, TXT, or Markdown files.
- Deduplicate identical uploads within a collection using a SHA-256 digest.
- Parse documents, split text into page-aware overlapping chunks, and index 768-dimensional Gemini embeddings.
- Ask questions against a selected collection using hybrid retrieval: PostgreSQL full-text search plus pgvector cosine similarity, combined with reciprocal rank fusion.
- Continue a conversation with follow-up questions; the backend includes earlier user and assistant turns as context for follow-ups.
- Use VerifyLens as a general-purpose streaming chatbot without selecting a collection; each thread keeps its own conversational context and saved replies.
- Switch the active collection from the sidebar or chat header without clearing the conversation. Each new message searches the collection currently selected.
- Ask a pre-configured follow-up to explain evidence, find more evidence, or compare sources.
- Receive a short clarification question when the model cannot resolve a follow-up reference from conversation context.
- Optionally retrieve evidence through explicitly configured MCP tools.
- Stream workflow stages, answer tokens, and claim verdicts to the browser using server-sent events (SSE).
- See claims marked `supported`, `contradicted`, or `unverified`, including confidence, rationale, source title, page, quote, and citation details.
- Retry an inconclusive search within a configured retry limit.
- Review contradictory findings with a human decision: approve, retry with feedback, or reject.
- Save thread messages, latest reports, audit runs, and LangGraph checkpoints in PostgreSQL so interrupted review can resume.
- Browse recent threads and return to saved conversations.
- Filter the claim ledger by verdict and expand citation details.
- Click a document citation to open the original source at its cited PDF page, with the exact quote highlighted beside the viewer.
- See upload transfer progress and the indexing stage, then re-index or remove documents from a collection.
- Use subtle chat, source-preview, and workflow animations; the UI respects the operating system's reduced-motion preference.
- Cache MCP results in Redis and apply per-tenant, per-route, per-client-IP sliding-window limits.

With no collection selected, VerifyLens answers in general chat mode. Selecting a collection switches that conversation to evidence-grounded research and enables the claim ledger.

## User flow and output

1. Create a collection from **＋ Collection**.
2. Select it and upload a PDF, TXT, or Markdown file (25 MB maximum by default).
3. Wait until the document status is `indexed`.
4. Ask a specific question about the document.
5. Follow the workflow chips as the app rewrites the question, retrieves evidence, adjudicates claims, optionally retries or pauses for review, then synthesizes the answer.
6. Inspect the claim ledger. Click a RAG citation to open the original file at the cited page and see its highlighted quote. MCP citations open the source website.

Example question:

> Does the report say that 42 participants completed the study?

The output contains a concise Markdown answer with citations such as `[C1]`, plus a structured claim ledger. A verdict can be `unverified` when the retrieved evidence is insufficient. The report also includes retry count, whether the retry budget was exhausted, token estimate, and latency.

## Architecture

```text
Browser (React + Vite)
  ├── collection, document, thread, and claim-ledger UI
  ├── Bearer-authenticated JSON requests
  └── SSE client for workflow updates and answer tokens
          │
          ▼
FastAPI (backend/app/main.py)
  ├── authentication, CORS, upload validation, rate limits
  ├── document parsing, chunking, embeddings, retrieval
  └── LangGraph research workflow
          ├── rewrite query and extract claims
          ├── retrieve PostgreSQL/pgvector and optional MCP evidence
          ├── adjudicate, retry, and human review
          └── synthesize citation-constrained Markdown
          │                         │
          ▼                         ▼
PostgreSQL + pgvector          Redis
  ├── corpora/documents           ├── rate-limit counters
  ├── original upload bytes       └── MCP result cache
  ├── chunks and embeddings
  ├── threads and audit reports
  └── LangGraph checkpoints
          │
          ▼
Gemini API (embeddings and generation); Groq generation fallback
```

### Research workflow

1. **Rewrite query** uses the saved conversation turns to form a standalone question and extract up to six claims. If a follow-up reference is unresolved, it asks one brief clarifying question before retrieval.
2. **Retrieve** embeds the question and searches the selected corpus. If enabled and configured, MCP tools run alongside RAG retrieval.
3. **Adjudicate** evaluates each claim only against retrieved evidence and builds source citations. The citation gate removes unsupported citation references and prevents a RAG citation without document, page, and chunk metadata.
4. **Retry routing** can refine the query and retrieve again when claims remain unverified, up to the configured retry cap.
5. **Human review** pauses on contradicted claims. The user can approve, retry with feedback, or reject the run.
6. **Synthesize** produces a streamed answer from the report and keeps only citation IDs present in the verdict ledger. Follow-up actions are placed below the answer.

## Repository layout

```text
backend/
  app/                 FastAPI routes, configuration, RAG, MCP, and graph workflow
  app/db/migrations/   PostgreSQL and pgvector schema
  tests/               Backend unit and contract tests
  pyproject.toml       Python dependencies and Ruff/pytest settings
frontend/
  src/main.tsx         React entry point and client-side thread routing
  src/app/style.css    Workspace styles
  src/components/      Workspace, sidebar, streaming chat, and claim ledger
  src/lib/              API and SSE clients
evals/                  Golden fixture validation
spec.md                 Full product and implementation specification
start.txt               Direct native macOS setup and run steps
.env.example            Safe configuration template; no provider credentials
```

## Requirements

- Python 3.12 or later (Python 3.13 works).
- Node.js (Node 22 is used in CI).
- PostgreSQL with the `vector` extension and Redis, either local or hosted.
- A Gemini API key for Gemini generation and embeddings. A Groq key can provide generation fallback.

The native local workflow does not require Docker. For the full macOS walkthrough, see [start.txt](start.txt).

## Quick start

The browser opens on the public product landing page. Choose **Open workspace** to use the chat and document research tools. The workspace is also available at `/app`, and saved threads use `/threads/<thread-id>`.

### 1. Configure the root `.env`

Copy `.env.example` to `.env`, then set provider keys and the database URLs. Never commit `.env`.

For the Homebrew services installed by `start.txt`, use:

```env
DATABASE_URL=postgresql://verifylens:change_me@localhost:5432/verifylens
REDIS_URL=redis://localhost:6379/0
GEMINI_API_KEY=replace_with_your_gemini_api_key
GROQ_API_KEY=replace_with_your_groq_api_key
VITE_API_BASE_URL=http://localhost:8000
```

For hosted services, replace `DATABASE_URL` with the PostgreSQL connection string copied from your Neon project's **Connect** dialog. Use the Redis **TCP** connection string from Upstash in `REDIS_URL`; this app uses a Redis TCP client, not Upstash's REST URL/token pair. On startup, the API applies the schema and creates the `vector` extension, so the PostgreSQL role must have permission to do so. The API stores uploaded file bytes in PostgreSQL to support source previews and re-indexing. Existing documents uploaded before that column was added need to be uploaded again to enable those actions.

### 2. Start the backend

From the repository root, run each command separately:

```sh
python3.13 -m venv .venv
source .venv/bin/activate
cd backend
python -m pip install -e ".[dev]"
python -m uvicorn app.main:app --reload --reload-dir app --host 0.0.0.0 --port 8000
```

If `.venv` already exists, skip the virtual-environment creation command. The API applies its database schema at startup. Check readiness at <http://localhost:8000/readyz>.

### 3. Start the frontend

Open a second terminal at the repository root and run:

```sh
cd frontend
npm install
set -a
source ../.env
set +a
npm run dev
```

Open <http://localhost:3000>. The browser uses the local app token automatically when the optional sidebar token field is blank. That token is separate from Gemini/Groq provider keys; provider credentials are read by the backend from `.env`.

## Configuration reference

All variables are read from the repository-root `.env` by the backend. `VITE_API_BASE_URL` is consumed by the frontend and is exposed to the browser by design. Other provider secrets stay in the backend environment.

| Variable | Purpose | Default/example |
| --- | --- | --- |
| `APP_ENV` | Environment name; production enables stricter checks. | `development` |
| `LOG_LEVEL` | API log level. | `INFO` |
| `API_HOST`, `API_PORT` | Backend bind address and port. | `0.0.0.0`, `8000` |
| `CORS_ORIGINS` | Explicit browser origins; dev also accepts localhost and private LAN origins. | `http://localhost:3000` |
| `DATABASE_URL` | PostgreSQL URL, including Neon URLs. | Local URL above |
| `REDIS_URL` | Redis TCP URL, including Upstash `rediss://` URLs. | Local URL above |
| `API_KEY_SECRET` | VerifyLens API Bearer token, not a model-provider key. | Local-only development value in `.env.example` |
| `API_KEYS_JSON` | Optional JSON map from additional Bearer keys to tenant IDs. | `{}` |
| `LLM_PROVIDER` | Provider preference setting retained in config. Current router tries configured Gemini first and may fall back to Groq on transient/network failure. | `gemini` |
| `GEMINI_API_KEY` | Gemini generation and embedding credential. | Required for embeddings |
| `GEMINI_MODEL` | Gemini generation model ID. | `gemini-4-hydrogen` |
| `GROQ_API_KEY` | Optional Groq generation fallback credential. | Empty |
| `GROQ_MODEL` | Groq chat-completion model ID. | `openai/gpt-oss-120b` |
| `EMBEDDING_MODEL` | Gemini embedding model ID. | `gemini-embedding-001` |
| `MCP_SERVERS_JSON` | JSON configuration for approved MCP read-only tools. | `[]` |
| `MCP_CACHE_TTL_SECONDS` | Lifetime for cached MCP tool results. | `1800` |
| `LANGGRAPH_STRICT_MSGPACK` | LangGraph checkpoint serialization option. | `true` |
| `MAX_GRAPH_RETRIES` | Maximum research retries, bounded from 0 through 3. | `1` |
| `MAX_UPLOAD_MB` | Upload size limit. | `25` |
| `MAX_DOCUMENT_CHUNKS` | Maximum chunks from a single upload. | `5000` |
| `REQUEST_TIMEOUT_SECONDS` | Overall upper bound for a streamed chat or research request. | `90` |
| `PROVIDER_TIMEOUT_SECONDS` | Per-provider network timeout; a timeout advances to the next configured provider when fallback is available. | `20` |
| `CHAT_RATE_LIMIT_PER_MINUTE` | Chat requests per tenant, route, and client IP. | `30` |
| `UPLOAD_RATE_LIMIT_PER_MINUTE` | Upload requests per tenant, route, and client IP. | `10` |
| `VITE_API_BASE_URL` | API URL used by the web client. | `http://localhost:8000` |

The local `API_KEY_SECRET` is only a development convenience. Use a strong unique value and managed secret injection for shared or production environments. If `API_KEYS_JSON` is used, each key maps to a tenant ID, for example `{"tenant-one-key":"tenant-one"}`.

## MCP search integration

MCP is optional. With `MCP_SERVERS_JSON=[]`, only uploaded corpus documents are searched. To enable an MCP search server, list the endpoint and explicitly approved tool names. Tool names must be discoverable from `tools/list`; calls have a maximum 10-second timeout and results are cached in Redis.

Example shape (replace with a server you trust):

```json
[
  {
    "name": "research",
    "url": "https://mcp.example.com/mcp",
    "allowed_tools": ["search"],
    "tools": [
      { "name": "search", "arguments": { "query": "$QUERY" } }
    ]
  }
]
```

Configure read-only search tools only. The server output is treated as evidence data and is not allowed to override workflow instructions.

## HTTP API

API routes under `/api/v1` require `Authorization: Bearer <API_KEY_SECRET>` or a mapped key from `API_KEYS_JSON`. `/healthz`, `/readyz`, and FastAPI's `/docs` and `/openapi.json` are available without that application token.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Process liveness. |
| `GET` | `/readyz` | PostgreSQL and Redis readiness. |
| `GET` | `/api/v1/config` | Retry cap, MCP configured flag, and names of provider keys loaded (never returns key values). |
| `POST` | `/api/v1/corpora` | Create a collection. |
| `GET` | `/api/v1/corpora` | List tenant collections and document counts. |
| `POST` | `/api/v1/docs` | Multipart document upload (`file`, `corpus_id`). |
| `GET` | `/api/v1/docs?corpus_id=<uuid>` | List documents in a collection. |
| `DELETE` | `/api/v1/docs/{doc_id}` | Delete a document and its chunks. |
| `POST` | `/api/v1/docs/{doc_id}/reindex` | Re-parse and re-embed the retained original file. |
| `GET` | `/api/v1/docs/{doc_id}/source` | Return the retained original file for an authenticated source preview. |
| `GET` | `/api/v1/threads` | List recent tenant threads. |
| `GET` | `/api/v1/threads/{thread_id}` | Load thread, report, and pending review state. |
| `PATCH` | `/api/v1/threads/{thread_id}` | Change the collection associated with a saved thread. |
| `POST` | `/api/v1/chat/stream` | Start a research run; returns SSE events. |
| `POST` | `/api/v1/chat/resume` | Resume a checkpoint after a human review decision; returns SSE. |

Chat request example:

```json
{
  "thread_id": "thread-uuid-or-stable-id",
  "message": "Does the document say 42 participants completed the study?",
  "mode": "research",
  "corpus_id": "collection-uuid",
  "enable_mcp": true,
  "max_retries": 1
}
```

Set `mode` to `chat` for general assistant replies or `research` for the evidence workflow (the default preserves compatibility with older clients). The stream emits `node_status`, `token`, `verdict`, `interrupt`, `report`, `done`, and `error` events as the workflow progresses. Resume requests accept `decision` as `approve`, `retry`, or `reject`, plus optional `feedback`.

## Checks and development

From the repository root:

```sh
make api-test
make web-check
make eval
```

The backend CI checks are:

```sh
cd backend
ruff check app tests
mypy app --ignore-missing-imports
pytest tests
```

The frontend CI checks are TypeScript and a Vite production build. `evals/run_evals.py` currently validates the golden fixture shape; model-quality thresholds from the spec still need a credentialed evaluation implementation.

## Troubleshooting

- **Browser says Backend offline:** check <http://localhost:8000/readyz>, then confirm `VITE_API_BASE_URL` points to the backend and restart both dev servers after editing `.env`. Development CORS allows localhost and private local-network origins; production must list exact trusted origins.
- **401 or 403 from VerifyLens:** sign in or create a workspace account. The optional API-token sign-in is for service clients and uses `API_KEY_SECRET` or a key configured in `API_KEYS_JSON`; it is separate from Gemini and Groq credentials.
- **Provider key missing:** check that `GEMINI_API_KEY` or `GROQ_API_KEY` is set in root `.env`, then restart the backend. `/api/v1/config` reports provider names only.
- **Embedding/indexing error:** Gemini credentials are required for embeddings. Confirm the Gemini key and `EMBEDDING_MODEL` are valid and that outbound HTTPS is available.
- **PostgreSQL/Redis readiness failure:** verify both connection URLs and credentials. For Upstash, use the TCP URL (usually `rediss://`), not the REST URL/token pair.
- **`Corpus not found`:** select an existing collection owned by the current API tenant.
- **Upload rejected:** accepted file extensions are `.pdf`, `.txt`, and `.md`; the MIME type must match and the file must be within `MAX_UPLOAD_MB`. The UI displays the server's reason beside the collection.
- **Source preview or re-index says original file is unavailable:** this can happen for documents uploaded before original file retention was added. Remove the old entry and upload its original file again.
- **Research timeout/provider failure:** check provider credentials and limits, reduce the question scope, and inspect backend logs using the request ID returned in the response headers.

## Deployment and boundaries

### Live deployment

- **Frontend:** [https://airesearchagent-dun.vercel.app](https://airesearchagent-dun.vercel.app)
- **API:** [https://research-agent-cun7.onrender.com](https://research-agent-cun7.onrender.com)
- **Health:** [`/healthz`](https://research-agent-cun7.onrender.com/healthz) checks that the API process is running. [`/readyz`](https://research-agent-cun7.onrender.com/readyz) checks PostgreSQL and Redis.

### Deployment configuration

The frontend is deployed on Vercel from the `frontend` root directory using the Vite preset, `npm run build`, and `dist` output. Set this Vercel environment variable for Production and Preview:

```env
VITE_API_BASE_URL=https://research-agent-cun7.onrender.com
```

The API is deployed on Render as a Docker web service from the `backend` root directory, with `./Dockerfile` as its Dockerfile path. Configure these values in Render's Environment settings:

| Variable | Production value |
| --- | --- |
| `APP_ENV` | `production` |
| `LOG_LEVEL` | `INFO` |
| `DATABASE_URL` | Hosted PostgreSQL connection URL; database must support `pgvector` |
| `REDIS_URL` | Hosted Redis TCP URL (not a REST URL) |
| `API_KEY_SECRET` | Unique secret of at least 32 characters; keep stable and private |
| `API_KEYS_JSON` | `{}` |
| `CORS_ORIGINS` | `https://airesearchagent-dun.vercel.app` |
| `GEMINI_API_KEY` | Your Gemini API key; required for embeddings |
| `GEMINI_MODEL` | `gemini-4-hydrogen` |
| `GROQ_API_KEY` | Optional Groq API key |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `EMBEDDING_MODEL` | `gemini-embedding-001` |
| `MAX_GRAPH_RETRIES` | `1` |
| `MAX_UPLOAD_MB` | `25` |
| `REQUEST_TIMEOUT_SECONDS` | `90` |
| `PROVIDER_TIMEOUT_SECONDS` | `20` |

Render can provide `API_KEY_SECRET` as a generated secret. Never copy database credentials, Redis credentials, provider keys, or the API secret into Vercel or the browser. `VITE_API_BASE_URL` is public frontend configuration, so it belongs in Vercel. Local development values belong in the root `.env`; `.env` is gitignored.

For a step-by-step setup, see [DEPLOYMENT.md](DEPLOYMENT.md). The root [render.yaml](render.yaml) defines the Render service and its environment variable defaults.

The tagged GitHub Actions workflow builds and pushes immutable GHCR images. It does not deploy those images to the current Render and Vercel services. Render and Vercel deploy from the GitHub repository. `deploy/nginx.conf` is for a separate self-hosted deployment with TLS termination and SSE proxy settings.

The API currently uses a static application credential plus optional key-to-tenant mappings. Production deployments should put credential issuance and rotation behind an identity system, inject secrets through the hosting platform, use explicit CORS origins, enable TLS, and restrict MCP tools to trusted read-only endpoints.

Original document bytes, page-aware text chunks, and embeddings are stored in PostgreSQL. Source text is also sent to Gemini for embeddings. The question, conversation context, claims, and retrieved evidence are sent to the configured generation provider (Gemini first when configured, with Groq available as fallback under the router's failure rules). MCP queries are sent to configured MCP endpoints. Do not upload material you are not authorized to store or process with these external providers.
