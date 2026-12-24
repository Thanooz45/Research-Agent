# VerifyLens

VerifyLens is a conversational research workspace for indexed corpora, claim-level verification, and inspectable citations.

## Local run

For native macOS setup and separate backend/frontend commands, follow [start.txt](start.txt). Set `GEMINI_API_KEY` for generation and 768-dimensional embeddings. `GROQ_API_KEY` is an optional generation fallback.

The default local bearer key is `local-dev-secret-change-me-32-chars`. Set a private `API_KEY_SECRET` for shared environments. Additional credentials can map to tenant IDs through `API_KEYS_JSON`, for example `{"tenant-one-key":"tenant-one"}`. Do not commit populated secrets. The web sidebar accepts a different key and saves it in browser local storage.

## MCP setup

`MCP_SERVERS_JSON` is a JSON array of HTTP MCP servers and explicitly approved tools. Each `tools` entry includes a tool name and arguments; use `$QUERY` for the current search query. Example:

```json
[{"name":"research","url":"https://mcp.example.com/mcp","allowed_tools":["search"],"tools":[{"name":"search","arguments":{"query":"$QUERY"}}]}]
```

Tools must also be discoverable from `tools/list`. Calls use a per-tool 10-second limit and Redis cache. Configure only read-only tools.

## Implemented path

- Tenant-key authenticated corpus, document, and thread routes.
- PDF, Markdown, and text parsing, corpus deduplication, bounded page-aware chunking, Gemini embeddings, and PostgreSQL hybrid retrieval using full-text plus vector RRF.
- Gemini generation with bounded transient retries and Groq fallback, evidence-only claim prompts, deterministic citation grounding, retry routing, and streamed answer deltas.
- PostgreSQL-backed LangGraph checkpoints and resume decisions for contradiction review.
- Redis sliding-window limits and MCP result cache; readiness checks cover Redis and PostgreSQL.
- Three-pane responsive web client with corpus creation, upload status, recent threads, sanitized Markdown, SSE parsing, verdict filters, citation details, and review controls.

## Checks and operational boundaries

Run `make api-test`, `make web-check`, and `make eval`. The golden eval command currently validates fixture shape only; the model quality thresholds from the spec still need a credentialed evaluation implementation. CI runs Ruff, mypy, pytest, ESLint, TypeScript, and the web build. The tagged deployment workflow builds and pushes immutable GHCR images; environment-specific database migration and service rollout steps still need to be connected to the target hosting environment. `deploy/nginx.conf` shows the TLS termination mount points and SSE proxy settings; replace its example hostname and mount real certificates.

The API currently uses one static credential from `API_KEY_SECRET` plus an optional key-to-tenant mapping in `API_KEYS_JSON`. For production, place credential issuance and rotation behind your identity system, use production-grade secret injection, and set explicit non-local CORS origins. LLM/provider keys and external MCP servers are required for those respective paths; local startup alone does not validate provider availability.
