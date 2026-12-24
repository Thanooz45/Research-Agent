from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
import uuid
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    Request,
    Response,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.types import Command

from app.api.limits import enforce_rate_limit
from app.config import settings
from app.db.postgres import cache, close, connect, db
from app.graph.llm_router import ProviderError
from app.graph.workflow import build_graph
from app.mcp.client import configured_servers
from app.rag.chunker import chunk_pages
from app.rag.embeddings import embed
from app.rag.parser import parse_document
from app.schemas.contracts import (
    ChatRequest,
    ClaimVerdict,
    CorpusCreate,
    ResumeRequest,
    VerificationReport,
)

logging.basicConfig(level=settings.log_level)
log = logging.getLogger("verifylens")
app = FastAPI(title="VerifyLens API", version="0.1.0")
dev_origin_regex = r"^https?://(?:localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.local|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})(?::\d+)?$" if settings.app_env == "development" else None
app.add_middleware(CORSMiddleware, allow_origins=[x.strip() for x in settings.cors_origins.split(",")], allow_origin_regex=dev_origin_regex, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
checkpointer_context:Any=None
research_graph:Any=None

@app.middleware("http")
async def request_context(request: Request, call_next):
    request_id = request.headers.get("x-request-id", str(uuid.uuid4()))
    request.state.request_id=request_id
    started=time.monotonic()
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    log.info("request complete",extra={"request_id":request_id,"method":request.method,"path":request.url.path,"status_code":response.status_code,"latency_ms":int((time.monotonic()-started)*1000)})
    return response

async def tenant_id(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Bearer API key required")
    key = authorization[7:]
    if key == settings.api_key_secret:
        return "local-tenant"
    try:
        mappings=json.loads(settings.api_keys_json)
    except json.JSONDecodeError as exc:
        raise HTTPException(503,"API key mapping is misconfigured") from exc
    tenant=mappings.get(key) if isinstance(mappings,dict) else None
    if not isinstance(tenant,str) or not tenant:
        raise HTTPException(403, "Invalid API key")
    return tenant

@app.on_event("startup")
async def startup():
    global checkpointer_context,research_graph
    await connect()
    sql = Path(__file__).parent / "db/migrations/001_init.sql"
    async with db().acquire() as conn:
        await conn.execute(sql.read_text())
    checkpointer_context=AsyncPostgresSaver.from_conn_string(settings.database_url)
    checkpointer=await checkpointer_context.__aenter__()
    await checkpointer.setup()
    research_graph=build_graph(checkpointer)
    configured_servers()
    if settings.api_keys_json:
        mappings=json.loads(settings.api_keys_json)
        if not isinstance(mappings,dict) or any(not isinstance(k,str) or not isinstance(v,str) or not v for k,v in mappings.items()):
            raise ValueError("API_KEYS_JSON must map API keys to tenant IDs")

@app.on_event("shutdown")
async def shutdown():
    global checkpointer_context,research_graph
    if checkpointer_context:
        await checkpointer_context.__aexit__(None,None,None)
        checkpointer_context=None; research_graph=None
    await close()

@app.get("/healthz")
async def health(): return {"status": "ok"}

@app.get("/readyz")
async def ready():
    try:
        async with db().acquire() as conn: await conn.fetchval("SELECT 1")
        await cache().ping()
        return {"status": "ready"}
    except Exception as exc: raise HTTPException(503, "A required service (PostgreSQL or Redis) is unavailable") from exc

@app.get("/api/v1/config")
async def public_config(tenant: str=Depends(tenant_id)):
    providers = [name for name, key in (("Gemini", settings.gemini_api_key), ("Groq", settings.groq_api_key)) if key]
    return {"max_retries":settings.max_graph_retries,"mcp_configured":bool(configured_servers()),"provider_keys":providers}

@app.post("/api/v1/corpora", status_code=201)
async def create_corpus(data: CorpusCreate, tenant: str = Depends(tenant_id)):
    async with db().acquire() as conn:
        row = await conn.fetchrow("INSERT INTO corpora(tenant_id,name,description) VALUES($1,$2,$3) RETURNING id::text id,name,description,created_at", tenant,data.name,data.description)
    return dict(row)

@app.get("/api/v1/corpora")
async def list_corpora(tenant: str = Depends(tenant_id)):
    async with db().acquire() as conn:
        rows = await conn.fetch("SELECT c.id::text id,c.name,c.description,c.created_at,count(d.id)::int document_count FROM corpora c LEFT JOIN documents d ON d.corpus_id=c.id WHERE c.tenant_id=$1 GROUP BY c.id ORDER BY c.created_at DESC",tenant)
    return [dict(row) for row in rows]

@app.post("/api/v1/docs", status_code=201)
async def upload_doc(request: Request,file: UploadFile=File(...), corpus_id: UUID=Form(...), tenant: str=Depends(tenant_id)):  # noqa: B008
    await enforce_rate_limit(request,tenant,"upload",settings.upload_rate_limit_per_minute)
    filename = Path(file.filename or "upload").name
    ext = Path(filename).suffix.lower()
    expected = {".pdf":"application/pdf", ".txt":"text/plain", ".md":"text/markdown"}
    if ext not in expected or (file.content_type not in (expected[ext], "application/octet-stream", "text/plain" if ext==".md" else expected[ext])):
        raise HTTPException(400,"Only matching PDF, TXT, and Markdown files are accepted")
    content = await file.read(settings.max_upload_mb*1024*1024+1)
    if len(content)>settings.max_upload_mb*1024*1024: raise HTTPException(413,"Upload exceeds configured limit")
    if ext==".pdf" and not content.startswith(b"%PDF-"): raise HTTPException(400,"The uploaded file is not a valid PDF")
    async with db().acquire() as conn:
        owner=await conn.fetchval("SELECT 1 FROM corpora WHERE id=$1::uuid AND tenant_id=$2",corpus_id,tenant)
        if not owner: raise HTTPException(404,"Corpus not found")
        digest=hashlib.sha256(content).hexdigest()
        old=await conn.fetchrow("SELECT id::text id,status FROM documents WHERE corpus_id=$1::uuid AND sha256=$2",corpus_id,digest)
        if old: return {"document_id":old["id"],"status":old["status"],"deduplicated":True}
        row=await conn.fetchrow("INSERT INTO documents(tenant_id,corpus_id,filename,sha256,mime_type,status) VALUES($1,$2::uuid,$3,$4,$5,'processing') RETURNING id::text id",tenant,corpus_id,filename,digest,expected[ext])
        doc_id=row["id"]
    try:
        pages=parse_document(filename,content); chunks=chunk_pages(pages)
        if len(chunks)>settings.max_document_chunks: raise HTTPException(413,"Document creates too many chunks for one upload")
        vectors=await embed([part[2] for part in chunks],task_type="RETRIEVAL_DOCUMENT")
        async with db().acquire() as conn, conn.transaction():
            for (page,index,text),vector in zip(chunks,vectors):
                encoded="["+",".join(str(float(x)) for x in vector)+"]"
                await conn.execute("INSERT INTO document_chunks(document_id,corpus_id,page_num,chunk_index,content,embedding) VALUES($1::uuid,$2::uuid,$3,$4,$5,$6::vector)",doc_id,corpus_id,page,index,text,encoded)
            await conn.execute("UPDATE documents SET status='indexed',page_count=$2 WHERE id=$1::uuid",doc_id,len(pages))
    except HTTPException:
        async with db().acquire() as conn: await conn.execute("UPDATE documents SET status='failed' WHERE id=$1::uuid",doc_id)
        raise
    except ProviderError as exc:
        async with db().acquire() as conn: await conn.execute("UPDATE documents SET status='failed' WHERE id=$1::uuid",doc_id)
        raise HTTPException(503,str(exc)) from exc
    except Exception as exc:
        async with db().acquire() as conn: await conn.execute("UPDATE documents SET status='failed' WHERE id=$1::uuid",doc_id)
        raise HTTPException(400,"Document parsing or indexing failed") from exc
    return {"document_id":doc_id,"status":"indexed","chunks":len(chunks),"deduplicated":False}

@app.delete("/api/v1/docs/{doc_id}",status_code=204)
async def delete_doc(doc_id: UUID, tenant: str=Depends(tenant_id)):
    async with db().acquire() as conn: result=await conn.execute("DELETE FROM documents WHERE id=$1::uuid AND tenant_id=$2",doc_id,tenant)
    if result.endswith("0"): raise HTTPException(404,"Document not found")
    return Response(status_code=204)

@app.get("/api/v1/threads")
async def threads(tenant: str=Depends(tenant_id)):
    async with db().acquire() as conn: rows=await conn.fetch("SELECT thread_id,title,corpus_id::text corpus_id,updated_at FROM threads WHERE tenant_id=$1 ORDER BY updated_at DESC LIMIT 100",tenant)
    return [dict(r) for r in rows]

@app.get("/api/v1/docs")
async def list_docs(corpus_id: UUID,tenant: str=Depends(tenant_id)):
    async with db().acquire() as conn:
        rows=await conn.fetch("SELECT d.id::text id,d.filename,d.status,d.page_count,d.created_at FROM documents d JOIN corpora c ON c.id=d.corpus_id WHERE d.corpus_id=$1::uuid AND c.tenant_id=$2 ORDER BY d.created_at DESC",corpus_id,tenant)
    return [dict(r) for r in rows]

@app.get("/api/v1/threads/{thread_id}")
async def get_thread(thread_id: str,tenant: str=Depends(tenant_id)):
    async with db().acquire() as conn: row=await conn.fetchrow("SELECT thread_id,title,corpus_id::text corpus_id,messages,latest_report,updated_at FROM threads WHERE thread_id=$1 AND tenant_id=$2",thread_id,tenant)
    if not row: raise HTTPException(404,"Thread not found")
    result=dict(row); result["messages"]=json.loads(result["messages"]) if isinstance(result["messages"],str) else result["messages"]; result["latest_report"]=json.loads(result["latest_report"]) if isinstance(result["latest_report"],str) else result["latest_report"]
    if research_graph:
        snapshot=await research_graph.aget_state({"configurable":{"thread_id":thread_id}})
        if snapshot.next:
            result["interrupted"]=True
            result["pending_verdicts"]=snapshot.values.get("verdicts",[])
            for task in snapshot.tasks:
                if task.interrupts:
                    result["interrupt_reason"]=task.interrupts[0].value.get("reason","Human review required")
                    break
    return result

def frame(event: str, data: dict) -> str: return f"event: {event}\ndata: {json.dumps(data,default=str)}\n\n"

@app.post("/api/v1/chat/stream")
async def chat(req: ChatRequest,request: Request,tenant: str=Depends(tenant_id)):
    await enforce_rate_limit(request,tenant,"chat",settings.chat_rate_limit_per_minute)
    if req.max_retries>settings.max_graph_retries: raise HTTPException(422,"max_retries exceeds server cap")
    async with db().acquire() as conn:
        if req.corpus_id and not await conn.fetchval("SELECT 1 FROM corpora WHERE id=$1::uuid AND tenant_id=$2",req.corpus_id,tenant): raise HTTPException(404,"Corpus not found")
        await conn.execute("INSERT INTO threads(thread_id,tenant_id,corpus_id,title) VALUES($1,$2,$3::uuid,$4) ON CONFLICT(thread_id) DO UPDATE SET updated_at=now(),corpus_id=COALESCE(EXCLUDED.corpus_id,threads.corpus_id) WHERE threads.tenant_id=$2",req.thread_id,tenant,req.corpus_id,req.message[:80])
        if not await conn.fetchval("SELECT 1 FROM threads WHERE thread_id=$1 AND tenant_id=$2",req.thread_id,tenant): raise HTTPException(404,"Thread not found")
        await conn.execute("UPDATE threads SET messages=messages || $3::jsonb,updated_at=now() WHERE thread_id=$1 AND tenant_id=$2",req.thread_id,tenant,json.dumps([{"role":"user","content":req.message}]))
    async def stream():
        started=time.monotonic()
        if research_graph is None:
            yield frame("error",{"code":"GRAPH_UNAVAILABLE","message":"Research workflow is not initialized."}); return
        config={"configurable":{"thread_id":req.thread_id}}
        initial={"messages":[{"role":"user","content":req.message}],"thread_id":req.thread_id,"corpus_id":req.corpus_id,"enable_mcp":req.enable_mcp,"retry_count":0,"max_retries":req.max_retries,"total_tokens":0}
        try:
            async with asyncio.timeout(settings.request_timeout_seconds):
                async for mode,payload in research_graph.astream(initial,config,stream_mode=["updates","custom"]):
                    if mode=="custom":
                        if isinstance(payload,dict) and payload.get("delta"): yield frame("token",{"delta":payload["delta"]})
                        continue
                    update=payload
                    if "__interrupt__" in update:
                        interrupts=update["__interrupt__"]
                        detail=interrupts[0].value if interrupts else {"reason":"Human review required"}
                        yield frame("interrupt",{"reason":detail.get("reason","Human review required"),"checkpoint_id":req.thread_id,"claims":detail.get("claims",[])})
                        continue
                    for node,values in update.items():
                        display={"rewrite_query":"rewrite_query","retrieve":"rag_retrieve","adjudicate":"adjudicate","refine_query":"retry_router","human_review":"human_review","synthesize":"synthesize","reject":"synthesize"}.get(node,node)
                        yield frame("node_status",{"node":display,"state":"running","detail":"Working"})
                        if node=="retrieve" and req.enable_mcp:
                            errors=values.get("mcp_errors",[])
                            yield frame("node_status",{"node":"mcp_retrieve","state":"running","detail":"Searching configured tools"})
                            passages=sum(1 for item in values.get("evidence",[]) if item.get("source_kind")=="mcp")
                            detail=f"External search returned {passages} passages"
                            if errors: detail=f"{len(errors)} external tools failed; continuing with retrieved evidence"
                            yield frame("node_status",{"node":"mcp_retrieve","state":"done","detail":detail})
                        if node=="adjudicate":
                            for verdict in values.get("verdicts",[]): yield frame("verdict",verdict)
                        yield frame("node_status",{"node":display,"state":"done","detail":"Complete"})
            state=await research_graph.aget_state(config); values=state.values
            if state.next:
                partial={"thread_id":req.thread_id,"query":values.get("standalone_query",req.message),"answer_markdown":"","verdicts":values.get("verdicts",[]),"retries_used":int(values.get("retry_count",0)),"budget_exhausted":False,"total_tokens":int(values.get("total_tokens",0)),"latency_ms":int((time.monotonic()-started)*1000),"status":"interrupted"}
                async with db().acquire() as conn:
                    await conn.execute("INSERT INTO audit_runs(thread_id,query,model,retries,budget_exhausted,prompt_tokens,completion_tokens,latency_ms,report) VALUES($1,$2,$3,$4,false,0,0,$5,$6::jsonb)",req.thread_id,partial["query"],values.get("model","unknown"),partial["retries_used"],partial["latency_ms"],json.dumps(partial))
                return
            query=values.get("standalone_query",req.message); answer=values.get("answer_markdown","")
            verdicts=[ClaimVerdict.model_validate(item) for item in values.get("verdicts",[])]
            elapsed=int((time.monotonic()-started)*1000); tokens=int(values.get("total_tokens",0)); model=values.get("model","unknown")
            report=VerificationReport(thread_id=req.thread_id,query=query,answer_markdown=answer,verdicts=verdicts,retries_used=int(values.get("retry_count",0)),budget_exhausted=bool(values.get("budget_exhausted",False)),total_tokens=tokens,latency_ms=elapsed)
            async with db().acquire() as conn:
                await conn.execute("UPDATE threads SET messages=messages || $3::jsonb,latest_report=$4::jsonb,updated_at=now() WHERE thread_id=$1 AND tenant_id=$2",req.thread_id,tenant,json.dumps([{"role":"assistant","content":answer}]),report.model_dump_json())
                await conn.execute("INSERT INTO audit_runs(thread_id,query,model,retries,budget_exhausted,prompt_tokens,completion_tokens,latency_ms,report) VALUES($1,$2,$3,$4,$5,0,0,$6,$7::jsonb)",req.thread_id,query,model,report.retries_used,report.budget_exhausted,elapsed,report.model_dump_json())
            yield frame("report",report.model_dump(mode="json")); yield frame("done",{"thread_id":req.thread_id,"status":"completed"})
        except Exception as exc:
            code=exc.code if isinstance(exc,ProviderError) else "REQUEST_TIMEOUT" if isinstance(exc,TimeoutError) else "GRAPH_RUN_FAILED"
            log.exception("research graph failed thread_id=%s request_id=%s code=%s",req.thread_id,getattr(request.state,"request_id","unknown"),code)
            yield frame("error",{"code":code,"message":"Research run failed. Partial answer content was retained; retry the request."})
    return StreamingResponse(stream(),media_type="text/event-stream",headers={"Cache-Control":"no-cache","X-Accel-Buffering":"no"})

@app.post("/api/v1/chat/resume")
async def resume(req: ResumeRequest,tenant: str=Depends(tenant_id)):
    async with db().acquire() as conn:
        if not await conn.fetchval("SELECT 1 FROM threads WHERE thread_id=$1 AND tenant_id=$2",req.thread_id,tenant): raise HTTPException(404,"Thread not found")
    if research_graph is None: raise HTTPException(503,"Research workflow is not initialized")
    config={"configurable":{"thread_id":req.thread_id}}
    snapshot=await research_graph.aget_state(config)
    if not snapshot.next: raise HTTPException(409,"No interrupted checkpoint is available for this thread")
    async def stream():
        started=time.monotonic()
        try:
            command=Command(resume={"decision":req.decision,"feedback":req.feedback or ""})
            async for mode,payload in research_graph.astream(command,config,stream_mode=["updates","custom"]):
                if mode=="custom":
                    if isinstance(payload,dict) and payload.get("delta"): yield frame("token",{"delta":payload["delta"]})
                    continue
                update=payload
                if "__interrupt__" in update:
                    details=update["__interrupt__"][0].value
                    yield frame("interrupt",{"reason":details.get("reason","Human review required"),"checkpoint_id":req.thread_id,"claims":details.get("claims",[])})
                    return
                for node,values in update.items():
                    display={"refine_query":"retry_router","retrieve":"rag_retrieve","adjudicate":"adjudicate","human_review":"human_review","synthesize":"synthesize","reject":"synthesize"}.get(node,node)
                    yield frame("node_status",{"node":display,"state":"running","detail":"Resuming review"})
                    if node=="adjudicate":
                        for verdict in values.get("verdicts",[]): yield frame("verdict",verdict)
                    yield frame("node_status",{"node":display,"state":"done","detail":"Complete"})
            state=await research_graph.aget_state(config); values=state.values
            if state.next: return
            verdicts=[ClaimVerdict.model_validate(item) for item in values.get("verdicts",[])]
            elapsed=int((time.monotonic()-started)*1000); query=values.get("standalone_query",""); answer=values.get("answer_markdown","")
            report=VerificationReport(thread_id=req.thread_id,query=query,answer_markdown=answer,verdicts=verdicts,retries_used=int(values.get("retry_count",0)),budget_exhausted=bool(values.get("budget_exhausted",False)),total_tokens=int(values.get("total_tokens",0)),latency_ms=elapsed)
            async with db().acquire() as conn:
                await conn.execute("UPDATE threads SET messages=messages || $3::jsonb,latest_report=$4::jsonb,updated_at=now() WHERE thread_id=$1 AND tenant_id=$2",req.thread_id,tenant,json.dumps([{"role":"assistant","content":answer}]),report.model_dump_json())
                await conn.execute("INSERT INTO audit_runs(thread_id,query,model,retries,budget_exhausted,prompt_tokens,completion_tokens,latency_ms,report) VALUES($1,$2,$3,$4,$5,0,0,$6,$7::jsonb)",req.thread_id,query,values.get("model","unknown"),report.retries_used,report.budget_exhausted,elapsed,report.model_dump_json())
            yield frame("report",report.model_dump(mode="json")); yield frame("done",{"thread_id":req.thread_id,"status":"completed"})
        except Exception:
            log.exception("resume failed thread_id=%s",req.thread_id)
            yield frame("error",{"code":"RESUME_FAILED","message":"Could not resume this verification run."})
    return StreamingResponse(stream(),media_type="text/event-stream",headers={"Cache-Control":"no-cache","X-Accel-Buffering":"no"})
