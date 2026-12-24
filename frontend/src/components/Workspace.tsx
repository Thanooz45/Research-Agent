"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, base, authHeaders, uploadDocument } from "../lib/api";
import { readSSE } from "../lib/sse";
import { Sidebar } from "./Sidebar";
import { NodeStatusBar } from "./NodeStatusBar";
import { VerdictLedger } from "./VerdictLedger";
import { ChatStream } from "./ChatStream";
import { HitlBanner } from "./HitlBanner";
import { SourcePreview } from "./SourcePreview";
import type { Citation, ClaimVerdict, Corpus, Document, Message, Thread, ThreadDetail } from "../types/contracts";

function errorMessage(error: unknown) {
  if (error instanceof TypeError) return `Cannot reach the API at ${base}. Start the backend and check NEXT_PUBLIC_API_BASE_URL.`;
  return error instanceof Error ? error.message : "The request failed. Please try again.";
}

export function Workspace({ initialThreadId = "" }: { initialThreadId?: string }) {
  const router = useRouter();
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const [thread, setThread] = useState(initialThreadId);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [corpora, setCorpora] = useState<Corpus[]>([]);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [corpus, setCorpus] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [verdicts, setVerdicts] = useState<ClaimVerdict[]>([]);
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState("");
  const [uploadNotice, setUploadNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [processingDocumentId, setProcessingDocumentId] = useState("");
  const [documentsVersion, setDocumentsVersion] = useState(0);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [interruptReason, setInterruptReason] = useState("");
  const [maxRetries, setMaxRetries] = useState(1);
  const [mcpConfigured, setMcpConfigured] = useState(false);
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const [providerKeys, setProviderKeys] = useState<string[] | null>(null);

  const reload = useCallback(async () => {
    try {
      const [nextCorpora, nextThreads] = await Promise.all([
        api<Corpus[]>("/api/v1/corpora"),
        api<Thread[]>("/api/v1/threads"),
      ]);
      setCorpora(nextCorpora);
      setThreads(nextThreads);
      setApiReady(true);
      setError((current) => current.startsWith("Cannot reach the API at ") ? "" : current);
    } catch (cause) {
      setApiReady(!(cause instanceof TypeError));
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    if (!thread) {
      const id = crypto.randomUUID();
      setThread(id);
      router.replace(`/threads/${id}`);
    }
  }, [thread, router]);

  useEffect(() => {
    void reload();
    api<{ max_retries: number; mcp_configured: boolean; provider_keys: string[] }>("/api/v1/config")
      .then((config) => { setMaxRetries(config.max_retries); setMcpConfigured(config.mcp_configured); setProviderKeys(config.provider_keys); })
      .catch((cause: unknown) => setError(errorMessage(cause)));
  }, [reload]);

  useEffect(() => {
    if (apiReady !== false) return;
    const timer = window.setInterval(() => {
      fetch(`${base}/readyz`)
        .then((response) => { if (response.ok) void reload(); })
        .catch(() => setApiReady(false));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [apiReady, reload]);

  useEffect(() => {
    if (!corpus) {
      setDocuments([]);
      return;
    }
    api<Document[]>(`/api/v1/docs?corpus_id=${encodeURIComponent(corpus)}`)
      .then(setDocuments)
      .catch((cause: unknown) => setError(errorMessage(cause)));
  }, [corpus, uploading, documentsVersion]);

  const applyThread = useCallback((detail: ThreadDetail) => {
    setCorpus(detail.corpus_id || "");
    setMessages(detail.messages || []);
    setAnswer(detail.interrupted ? "" : detail.latest_report?.answer_markdown || "");
    setVerdicts(detail.interrupted ? detail.pending_verdicts || [] : detail.latest_report?.verdicts || []);
    setInterruptReason(detail.interrupt_reason || "");
  }, []);

  useEffect(() => {
    if (!initialThreadId) return;
    setThread(initialThreadId);
    api<ThreadDetail>(`/api/v1/threads/${initialThreadId}`)
      .then(applyThread)
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 404) return;
        setError(errorMessage(cause));
      });
  }, [initialThreadId, applyThread]);

  function newThread() {
    const id = crypto.randomUUID();
    setThread(id);
    setMessages([]);
    setQuestion("");
    setAnswer("");
    setVerdicts([]);
    setStatuses({});
    setInterruptReason("");
    setError("");
    router.push(`/threads/${id}`);
  }

  async function selectThread(id: string) {
    setThread(id);
    router.push(`/threads/${id}`);
    try {
      applyThread(await api<ThreadDetail>(`/api/v1/threads/${id}`));
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function selectCollection(id: string) {
    setCorpus(id);
    setError("");
    if (!thread) return;
    try {
      await api(`/api/v1/threads/${thread}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ corpus_id: id || null }),
      });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) return;
      setError(errorMessage(cause));
    }
  }

  async function createCorpus() {
    const name = window.prompt("Name this source collection");
    if (!name?.trim()) return;
    try {
      const created = await api<Corpus>("/api/v1/corpora", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      await reload();
      await selectCollection(created.id);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function upload(file: File) {
    if (!corpus) return;
    setUploading(true);
    setUploadProgress(0);
    setUploadStage(`Uploading ${file.name}`);
    setUploadNotice(null);
    setError("");
    try {
      const result = await uploadDocument(file, corpus, (percent, indexing) => {
        setUploadProgress(percent);
        if (indexing) setUploadStage("Indexing with Gemini…");
        else setUploadStage(`Uploading ${file.name}`);
      });
      if (result.deduplicated && result.status !== "indexed") {
        setUploadNotice({ kind: "error", text: "This file is already in the collection but did not finish indexing. Use Re-index to retry." });
      } else {
        setUploadNotice({ kind: "success", text: result.deduplicated ? "This exact file is already indexed." : `${file.name} indexed · ${result.pages} page${result.pages === 1 ? "" : "s"} · ${result.chunks} searchable passages.` });
      }
      setDocumentsVersion((version) => version + 1);
      await reload();
    } catch (cause) {
      const message = cause instanceof ApiError && cause.status === 503
        ? "Indexing needs Gemini embeddings. Check GEMINI_API_KEY in the backend .env, then re-index this file."
        : errorMessage(cause);
      setUploadNotice({ kind: "error", text: message });
      setError(message);
    } finally {
      setUploading(false);
      setUploadStage("");
    }
  }

  async function reindexDocument(document: Document) {
    setProcessingDocumentId(document.id);
    setUploadNotice(null);
    try {
      const result = await api<{ pages: number; chunks: number }>(`/api/v1/docs/${document.id}/reindex`, { method: "POST" });
      setUploadNotice({ kind: "success", text: `${document.filename} re-indexed · ${result.pages} pages · ${result.chunks} searchable passages.` });
      setDocumentsVersion((version) => version + 1);
    } catch (cause) {
      setUploadNotice({ kind: "error", text: errorMessage(cause) });
    } finally {
      setProcessingDocumentId("");
    }
  }

  async function removeDocument(document: Document) {
    if (!window.confirm(`Remove ${document.filename} and its indexed passages from this collection?`)) return;
    setProcessingDocumentId(document.id);
    try {
      await api(`/api/v1/docs/${document.id}`, { method: "DELETE" });
      setUploadNotice({ kind: "success", text: `${document.filename} removed from this collection.` });
      setDocumentsVersion((version) => version + 1);
    } catch (cause) {
      setUploadNotice({ kind: "error", text: errorMessage(cause) });
    } finally {
      setProcessingDocumentId("");
    }
  }

  function setFollowUp(prompt: string) {
    setQuestion(prompt);
    questionInput.current?.focus();
  }

  function handleStreamEvent(event: { event: string; data: Record<string, unknown> }) {
    const data = event.data;
    if (event.event === "node_status" && typeof data.node === "string" && typeof data.state === "string") {
      setStatuses((current) => ({ ...current, [data.node as string]: data.state as string }));
    } else if (event.event === "token" && typeof data.delta === "string") {
      setAnswer((current) => current + (data.delta as string));
    } else if (event.event === "verdict") {
      const verdict = data as unknown as ClaimVerdict;
      setVerdicts((current) => [...current.filter((old) => old.claim_id !== verdict.claim_id), verdict]);
    } else if (event.event === "interrupt") {
      setInterruptReason(typeof data.reason === "string" ? data.reason : "Human review required");
    } else if (event.event === "error") {
      const code = typeof data.code === "string" ? data.code : "REQUEST_FAILED";
      const message = typeof data.message === "string" ? data.message : "The research request failed.";
      setError(`${code}: ${message}`);
      return true;
    } else if (event.event === "report") {
      const report = data as unknown as { answer_markdown: string; verdicts: ClaimVerdict[] };
      setAnswer(report.answer_markdown);
      setVerdicts(report.verdicts || []);
      setMessages((current) => [...current, { role: "assistant", content: report.answer_markdown }]);
    }
    return false;
  }

  async function send() {
    if (!question.trim() || busy || interruptReason || !thread) return;
    const submitted = question.trim();
    if (!corpus && !mcpConfigured) {
      setQuestion("");
      setMessages((current) => [...current, { role: "user", content: submitted }, { role: "assistant", content: "I need a source to verify this. Create a collection, upload a PDF, TXT, or Markdown file, and ask your question again. I will return an answer with a claim by claim evidence ledger." }]);
      return;
    }
    setBusy(true);
    setError("");
    setInterruptReason("");
    setAnswer("");
    setVerdicts([]);
    setStatuses({});
    setQuestion("");
    setMessages((current) => [...current, { role: "user", content: submitted }]);
    try {
      const response = await fetch(`${base}/api/v1/chat/stream`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: thread, message: submitted, corpus_id: corpus || null, enable_mcp: true, max_retries: maxRetries }),
      });
      let failed = false;
      for await (const event of readSSE(response)) failed = handleStreamEvent(event) || failed;
      if (failed) setQuestion(submitted);
      setApiReady(true);
    } catch (cause) {
      setQuestion(submitted);
      setError(`${errorMessage(cause)} Your question is still here; edit it or retry when the API is ready.`);
    } finally {
      setBusy(false);
      void reload();
    }
  }

  async function resume(decision: string, feedback: string) {
    const previousReason = interruptReason;
    setBusy(true);
    setError("");
    setInterruptReason("");
    setAnswer("");
    setStatuses({});
    try {
      const response = await fetch(`${base}/api/v1/chat/resume`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: thread, decision, feedback }),
      });
      for await (const event of readSSE(response)) handleStreamEvent(event);
    } catch (cause) {
      setInterruptReason(previousReason);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
      void reload();
    }
  }

  const visibleAnswer = answer && !messages.some((message) => message.role === "assistant" && message.content === answer);
  const examples = ["Summarize the main findings", "What evidence supports this claim?", "Compare the sources"];
  const collectionName = corpora.find((item) => item.id === corpus)?.name;
  const researchStatus = busy
    ? statuses.rag_retrieve === "running" ? `Searching ${collectionName ? `${collectionName} documents` : "connected sources"}…`
      : statuses.adjudicate === "running" ? "Checking claims against the retrieved evidence…"
        : statuses.synthesize === "running" ? "Writing an answer with citations…"
          : "Understanding your question and conversation…"
    : collectionName ? `Using ${collectionName} · follow-ups stay in this chat`
      : "Select a collection to ground this chat in your documents";

  return (
    <main className="shell">
      <Sidebar corpora={corpora} corpus={corpus} setCorpus={selectCollection} onUpload={upload} uploadProgress={uploadProgress} uploadStage={uploadStage} uploadNotice={uploadNotice} threads={threads} onNewThread={newThread} onSelectThread={selectThread} onCreateCorpus={createCorpus} onReindexDocument={reindexDocument} onRemoveDocument={removeDocument} processingDocumentId={processingDocumentId} activeThread={thread} documents={documents} uploading={uploading} />
      <section className="chat">
        <header className="chat-header">
          <div className="chat-title-block"><small>VERIFYLENS · RESEARCH WORKSPACE</small><h2>Ask with evidence</h2><label className="header-collection"><span>Collection</span><select aria-label="Collection for this chat" value={corpus} onChange={(event) => void selectCollection(event.target.value)}><option value="">No collection</option>{corpora.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
          <div className="connection-status"><span className={`live ${apiReady === false ? "offline" : ""}`}><i />{uploading ? "Indexing source" : busy ? "Researching" : apiReady === false ? "Backend offline" : apiReady === null ? "Connecting" : "Backend online"}</span><span className={`provider-ready ${providerKeys?.length ? "configured" : ""}`}>{providerKeys === null ? "Provider config unchecked" : providerKeys.length ? `${providerKeys.join(" + ")} key loaded` : "No model provider key loaded"}</span></div>
        </header>
        <NodeStatusBar statuses={statuses} />
        <div className={`research-context ${busy ? "active" : ""}`} aria-live="polite"><span className="context-pulse" />{researchStatus}</div>
        <div className="conversation">
          {!messages.length && !answer && !interruptReason && (
            <section className="welcome">
              <div className="welcome-mark" aria-hidden="true">V</div>
              <p className="eyebrow">YOUR RESEARCH ASSISTANT</p>
              <h1>What would you like<br />to understand?</h1>
              <p className="welcome-copy">Ask a question, add your sources, and get a clear answer with claims you can check.</p>
              <div className="example-prompts">{examples.map((example) => <button key={example} type="button" onClick={() => setQuestion(example)}>{example}<span>↗</span></button>)}</div>
              {!corpus && <p className="source-hint">Tip: create a corpus and upload a PDF, TXT, or Markdown file for source grounded answers.</p>}
            </section>
          )}
          {messages.map((message, index) => <div className={`message ${message.role}`} key={`${thread}-${index}`}>{message.role === "assistant" ? <ChatStream answer={message.content} /> : message.content}</div>)}
          {visibleAnswer && <div className="message assistant"><ChatStream answer={answer} /></div>}
          {busy && !answer && <div className="thinking"><span /><span /><span /> Checking your question against the research workflow…</div>}
          {!busy && !interruptReason && messages.at(-1)?.role === "assistant" && verdicts.length > 0 && <div className="follow-up-actions" aria-label="Suggested follow-up questions"><span>Continue exploring</span><button onClick={() => setFollowUp("Explain the evidence for each claim in your last answer, and show how each source quote supports or contradicts it.")}>Explain evidence</button><button onClick={() => setFollowUp("Find more evidence for the claims in your last answer and update their verdicts.")}>Find more evidence</button><button onClick={() => setFollowUp("Compare the sources in your last answer. Show where they agree or conflict.")}>Compare sources</button></div>}
          {interruptReason && <HitlBanner reason={interruptReason} onDecision={resume} />}
          {error && <div className="error" role="alert"><strong>Something needs attention</strong><span>{error}</span></div>}
        </div>
        <form className="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <textarea ref={questionInput} aria-label="Your research question" value={question} onChange={(event) => setQuestion(event.target.value)} disabled={Boolean(interruptReason)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder={interruptReason ? "Resolve the review above to continue" : "Ask anything about your sources…"} />
          <div className="composer-footer"><span>Enter to send · Shift + Enter for a new line</span><button disabled={busy || Boolean(interruptReason) || !question.trim()}>{busy ? "Researching…" : error ? "Retry ↗" : "Ask VerifyLens ↗"}</button></div>
        </form>
        <p className="privacy-note">Answers include a claim ledger so you can inspect the evidence behind them.</p>
      </section>
      <aside className="inspector"><div className="inspector-head"><small>RESEARCH DETAILS</small><h2>Claim ledger</h2><p>Evidence and verification for this answer.</p></div><VerdictLedger verdicts={verdicts} onOpenCitation={setActiveCitation} /></aside>
      {activeCitation && <SourcePreview citation={activeCitation} onClose={() => setActiveCitation(null)} />}
    </main>
  );
}
