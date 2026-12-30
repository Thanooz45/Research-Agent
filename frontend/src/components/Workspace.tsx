import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Menu, PanelLeftOpen, Plus, Trash2, UploadCloud } from "lucide-react";
import { api, ApiError, base, downloadExport, uploadDocument } from "../lib/api";
import { useAuth } from "../hooks/useAuth";
import { useChatStream } from "../hooks/useChatStream";
import { useFileAttachments } from "../hooks/useFileAttachments";
import { useTheme } from "../hooks/useTheme";
import type {
  AppConfig,
  Citation,
  ClaimVerdict,
  Corpus,
  Document,
  Message,
  Thread,
  ThreadDetail,
} from "../types/contracts";
import { Composer } from "./Composer";
import { AuthScreen, ConfirmDialog, InputDialog, LibraryModal, SettingsModal } from "./Dialogs";
import { HitlBanner } from "./HitlBanner";
import { MessageList } from "./MessageList";
import { RightPanel } from "./RightPanel";
import { Sidebar } from "./Sidebar";

function errorMessage(error: unknown) {
  if (error instanceof TypeError) return `Cannot reach the API at ${base}.`;
  return error instanceof Error ? error.message : "The request failed. Please try again.";
}

export function Workspace({ initialThreadId = "" }: { initialThreadId?: string }) {
  const { theme, setTheme } = useTheme();
  const { user, checking, authError, login, register, loginWithApiKey, logout, refresh } = useAuth();

  const [thread, setThread] = useState(initialThreadId);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [corpora, setCorpora] = useState<Corpus[]>([]);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [corpus, setCorpus] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pendingMessageId, setPendingMessageId] = useState<string | null>(null);

  const [webSearch, setWebSearch] = useState(false);
  const [verifyMode, setVerifyMode] = useState(false);
  const [deepResearch, setDeepResearch] = useState(false);
  const [requireHumanReview, setRequireHumanReview] = useState(
    () => localStorage.getItem("verifylens-hitl") === "true",
  );

  const [planDraft, setPlanDraft] = useState<{ query: string; steps: string[] } | null>(null);
  const [planning, setPlanning] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [panelCitations, setPanelCitations] = useState<Citation[]>([]);
  const [panelVerdicts, setPanelVerdicts] = useState<ClaimVerdict[]>([]);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Thread | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Thread | null>(null);
  const [docDeleteTarget, setDocDeleteTarget] = useState<Document | null>(null);

  const [config, setConfig] = useState<AppConfig | null>(null);
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);

  const {
    busy,
    streamingAnswer,
    progressSteps,
    liveVerdicts,
    interruptReason,
    setInterruptReason,
    error,
    setError,
    runStream,
    stop,
    resetLive,
  } = useChatStream();

  const { attachments, addFiles, retryAttachment, removeAttachment, clearAttachments } =
    useFileAttachments((resolvedCorpus) => {
      setCorpus((cur) => cur || resolvedCorpus);
    });

  useEffect(() => {
    localStorage.setItem("verifylens-hitl", String(requireHumanReview));
  }, [requireHumanReview]);

  useEffect(() => {
    if (!thread) {
      const id = crypto.randomUUID();
      setThread(id);
      window.history.replaceState({}, "", `/threads/${id}`);
    }
  }, [thread]);

  const reload = useCallback(async () => {
    if (!user) return;
    try {
      const [nextCorpora, nextThreads, nextConfig] = await Promise.all([
        api<Corpus[]>("/api/v1/corpora"),
        api<Thread[]>("/api/v1/threads"),
        api<AppConfig>("/api/v1/config"),
      ]);
      setCorpora(nextCorpora);
      setThreads(nextThreads);
      setConfig(nextConfig);
      setApiReady(true);
    } catch (cause) {
      setApiReady(!(cause instanceof TypeError));
      if (cause instanceof ApiError && cause.status === 401) {
        void refresh();
      } else {
        setError(errorMessage(cause));
      }
    }
  }, [user, refresh, setError]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadCorpusDocs = useCallback(async (corpusId: string) => {
    if (!corpusId) {
      setDocuments([]);
      return;
    }
    try {
      const docs = await api<Document[]>(`/api/v1/docs?corpus_id=${encodeURIComponent(corpusId)}`);
      setDocuments(docs);
    } catch {
      setDocuments([]);
    }
  }, []);

  useEffect(() => {
    void loadCorpusDocs(corpus);
  }, [corpus, loadCorpusDocs]);

  const applyThread = useCallback(
    (detail: ThreadDetail) => {
      setCorpus(detail.corpus_id || "");
      const loadedMessages = detail.messages || [];
      setMessages(loadedMessages);
      const lastAssistant = [...loadedMessages].reverse().find((m) => m.role === "assistant");
      const cites = lastAssistant?.citations || detail.latest_report?.citations || [];
      const verds = detail.interrupted
        ? detail.pending_verdicts || []
        : lastAssistant?.verdicts || detail.latest_report?.verdicts || [];
      setPanelCitations(cites);
      setPanelVerdicts(verds);
      setActiveCitation(null);
      setInterruptReason(detail.interrupt_reason || "");
      resetLive();
      clearAttachments();
      setPlanDraft(null);
    },
    [clearAttachments, resetLive, setInterruptReason],
  );

  useEffect(() => {
    if (!user || !initialThreadId) return;
    setThread(initialThreadId);
    api<ThreadDetail>(`/api/v1/threads/${initialThreadId}`)
      .then(applyThread)
      .catch((cause) => {
        if (cause instanceof ApiError && cause.status === 404) return;
        setError(errorMessage(cause));
      });
  }, [user, initialThreadId, applyThread, setError]);

  function startNewChat() {
    if (busy) stop();
    const id = crypto.randomUUID();
    setThread(id);
    setMessages([]);
    setCorpus("");
    setDocuments([]);
    setQuestion("");
    setPendingMessageId(null);
    setPanelCitations([]);
    setPanelVerdicts([]);
    setActiveCitation(null);
    setRightPanelOpen(false);
    setPlanDraft(null);
    clearAttachments();
    resetLive();
    window.history.pushState({}, "", `/threads/${id}`);
  }

  async function selectThread(id: string) {
    if (busy) stop();
    setThread(id);
    window.history.pushState({}, "", `/threads/${id}`);
    try {
      applyThread(await api<ThreadDetail>(`/api/v1/threads/${id}`));
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function selectCollection(id: string) {
    setCorpus(id);
    if (!thread) return;
    try {
      await api(`/api/v1/threads/${thread}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ corpus_id: id || null }),
      });
    } catch (cause) {
      if (!(cause instanceof ApiError && cause.status === 404)) {
        setError(errorMessage(cause));
      }
    }
  }

  async function submitChat(opts: {
    text: string;
    messageId?: string;
    editMessageId?: string;
    researchPlan?: string[];
    overrideDeepResearch?: boolean;
  }) {
    if (!thread || busy || interruptReason) return;
    const trimmed = opts.text.trim();
    const validAttachments = attachments.filter((a) => a.status !== "failed");
    const attachmentIds = validAttachments.map((a) => a.documentId).filter(Boolean) as string[];
    const effectiveCorpus = corpus || validAttachments.find((a) => a.corpusId)?.corpusId || "";

    if (!trimmed && attachmentIds.length === 0) return;

    const useDeep = opts.overrideDeepResearch ?? deepResearch;
    if (useDeep && !opts.researchPlan && trimmed) {
      setPlanning(true);
      setError("");
      try {
        const res = await api<{ sub_questions: string[] }>("/api/v1/chat/deep-research/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ thread_id: thread, query: trimmed, corpus_id: effectiveCorpus || null }),
        });
        setPlanDraft({ query: trimmed, steps: res.sub_questions });
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        setPlanning(false);
      }
      return;
    }

    const msgId = opts.messageId || pendingMessageId || crypto.randomUUID();
    const displayUserText = trimmed || `Attached ${validAttachments.map((a) => a.filename).join(", ")}`;

    setQuestion("");
    setPlanDraft(null);
    setMessages((cur) => {
      let next = cur;
      if (opts.editMessageId) {
        const idx = cur.findIndex((m) => m.id === opts.editMessageId);
        if (idx >= 0) next = cur.slice(0, idx);
      }
      const last = next.at(-1);
      if (last?.role === "user" && (last.id === msgId || last.content === displayUserText)) {
        return next;
      }
      return [...next, { id: msgId, role: "user", content: displayUserText }];
    });

    const payloadMode = useDeep ? "deep_research" : verifyMode ? "verify" : "auto";
    const ok = await runStream(
      "/api/v1/chat/stream",
      {
        thread_id: thread,
        message: trimmed,
        message_id: msgId,
        edit_message_id: opts.editMessageId || null,
        corpus_id: effectiveCorpus || null,
        mode: payloadMode,
        enable_mcp: Boolean(config?.mcp_configured && (webSearch || effectiveCorpus)),
        web_search: webSearch,
        verify_mode: verifyMode,
        require_human_review: requireHumanReview,
        max_retries: config?.max_retries ?? 1,
        attachment_ids: attachmentIds,
        research_plan: opts.researchPlan || null,
      },
      (report) => {
        const assistantMsg: Message = {
          id: report.message_id || crypto.randomUUID(),
          role: "assistant",
          content: report.answer_markdown,
          intent: report.intent,
          general_knowledge: report.general_knowledge,
          citations: report.citations || [],
          verdicts: report.verdicts || [],
          suggested_questions: report.suggested_questions || [],
        };
        setMessages((cur) => [...cur, assistantMsg]);
        setPanelCitations(assistantMsg.citations || []);
        setPanelVerdicts(assistantMsg.verdicts || []);
        clearAttachments();
      },
    );

    if (!ok) {
      setPendingMessageId(msgId);
      setQuestion(trimmed);
    } else {
      setPendingMessageId(null);
      if (effectiveCorpus) void loadCorpusDocs(effectiveCorpus);
    }
    void reload();
  }

  async function handleResume(decision: string, feedback: string) {
    const prev = interruptReason;
    const ok = await runStream(
      "/api/v1/chat/resume",
      { thread_id: thread, decision, feedback },
      (report) => {
        const assistantMsg: Message = {
          id: report.message_id || crypto.randomUUID(),
          role: "assistant",
          content: report.answer_markdown,
          intent: report.intent,
          general_knowledge: report.general_knowledge,
          citations: report.citations || [],
          verdicts: report.verdicts || [],
        };
        setMessages((cur) => [...cur, assistantMsg]);
        setPanelCitations(assistantMsg.citations || []);
        setPanelVerdicts(assistantMsg.verdicts || []);
      },
    );
    if (!ok) setInterruptReason(prev);
    void reload();
  }

  function handleRegenerate() {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    void submitChat({
      text: lastUser.content,
      messageId: lastUser.id,
      editMessageId: lastUser.id,
      overrideDeepResearch: false,
    });
  }

  function handleEditMessage(message: Message, nextContent: string) {
    void submitChat({
      text: nextContent,
      editMessageId: message.id,
      overrideDeepResearch: false,
    });
  }

  async function handleFeedback(messageId: string, feedback: "up" | "down" | null) {
    setMessages((cur) => cur.map((m) => (m.id === messageId ? { ...m, feedback } : m)));
    try {
      await api(`/api/v1/threads/${thread}/messages/${messageId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feedback }),
      });
    } catch {
      // ignore transient error
    }
  }

  function openCitation(citation: Citation, msg: Message) {
    setPanelCitations(msg.citations || []);
    setPanelVerdicts(msg.verdicts || []);
    setActiveCitation(citation);
    setRightPanelOpen(true);
  }

  function openSourcesForMessage(msg: Message) {
    const cites = msg.citations || [];
    setPanelCitations(cites);
    setPanelVerdicts(msg.verdicts || []);
    setActiveCitation(cites[0] || null);
    setRightPanelOpen(true);
  }

  if (checking) {
    return (
      <main className="auth-page">
        <p className="loading-note">Loading workspace…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onLogin={login}
        onRegister={register}
        onApiKeyLogin={loginWithApiKey}
        error={authError}
      />
    );
  }

  const activeThreadTitle = threads.find((t) => t.thread_id === thread)?.title;
  const activeCorpusName = corpora.find((c) => c.id === corpus)?.name;
  const isEmpty = messages.length === 0 && !busy && !streamingAnswer && !planDraft;

  const exampleActions = [
    "Summarize the main findings of my files",
    "Compare two ideas or documents in a table",
    "Write a clear project update email",
    "Verify key claims with citations",
  ];

  return (
    <div
      className={`workspace-shell ${sidebarOpen ? "sidebar-expanded" : "sidebar-collapsed"} ${rightPanelOpen ? "panel-open" : ""}`}
      onDragEnter={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          dragDepth.current += 1;
          setIsDragging(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
        }
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setIsDragging(false);
        if (e.dataTransfer?.files?.length) {
          addFiles(e.dataTransfer.files, { corpusId: corpus || undefined, threadId: thread });
        }
      }}
    >
      <Sidebar
        open={sidebarOpen}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onToggleCollapse={() => setSidebarOpen((v) => !v)}
        threads={threads}
        activeThread={thread}
        onNewThread={startNewChat}
        onSelectThread={(id) => void selectThread(id)}
        onRenameThread={(t) => setRenameTarget(t)}
        onDeleteThread={(t) => setDeleteTarget(t)}
        onOpenLibrary={() => setLibraryOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        user={user}
        onLogout={() => void logout()}
        activeCorpusName={activeCorpusName}
      />

      <main className="chat-column">
        <header className="top-bar">
          <div className="top-bar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={20} />
            </button>
            {!sidebarOpen && (
              <button
                type="button"
                className="icon-btn desktop-only"
                onClick={() => setSidebarOpen(true)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
              >
                <PanelLeftOpen size={19} />
              </button>
            )}
            <h1 className="top-bar-title">{activeThreadTitle || "New chat"}</h1>
            {activeCorpusName && <span className="collection-pill">{activeCorpusName}</span>}
          </div>

          <div className="top-bar-right">
            {(panelCitations.length > 0 || panelVerdicts.length > 0) && (
              <button
                type="button"
                className={`btn-outline sources-toggle-btn ${rightPanelOpen ? "active" : ""}`}
                onClick={() => setRightPanelOpen((v) => !v)}
              >
                <BookOpen size={16} />
                <span>Sources</span>
              </button>
            )}
          </div>
        </header>

        {isEmpty ? (
          <section className="empty-state">
            <div className="empty-state-inner">
              <h2>What would you like to explore?</h2>
              <p className="empty-subtitle">
                Drop any PDF, Office file, spreadsheet, or image below—or just start chatting.
              </p>

              <Composer
                centered
                value={question}
                onChange={setQuestion}
                onSend={() => void submitChat({ text: question })}
                onStop={stop}
                busy={busy || planning}
                disabled={Boolean(interruptReason)}
                attachments={attachments}
                onAttachFiles={(files) => addFiles(files, { corpusId: corpus || undefined, threadId: thread })}
                onRetryAttachment={(id) => retryAttachment(id, { corpusId: corpus || undefined, threadId: thread })}
                onRemoveAttachment={(id) => void removeAttachment(id)}
                webSearch={webSearch}
                onToggleWebSearch={() => setWebSearch((v) => !v)}
                verifyMode={verifyMode}
                onToggleVerifyMode={() => setVerifyMode((v) => !v)}
                deepResearch={deepResearch}
                onToggleDeepResearch={() => setDeepResearch((v) => !v)}
                webSearchAvailable={Boolean(config?.web_search_available ?? true)}
              />

              <div className="example-grid">
                {exampleActions.map((example) => (
                  <button
                    key={example}
                    type="button"
                    className="example-chip"
                    onClick={() => setQuestion(example)}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          </section>
        ) : (
          <>
            <MessageList
              messages={messages}
              streamingAnswer={streamingAnswer}
              busy={busy}
              progressSteps={progressSteps}
              liveVerdicts={liveVerdicts}
              onOpenCitation={openCitation}
              onOpenSources={openSourcesForMessage}
              onCopy={(txt) => void navigator.clipboard?.writeText(txt)}
              onRegenerate={handleRegenerate}
              onEditMessage={handleEditMessage}
              onFeedback={(id, fb) => void handleFeedback(id, fb)}
              onSelectSuggestion={(q) => void submitChat({ text: q })}
              onExportMessage={(msg, format) =>
                void downloadExport({
                  title: activeThreadTitle || "VerifyLens Export",
                  content_markdown: msg.content,
                  citations: msg.citations || [],
                  verdicts: msg.verdicts || [],
                  format,
                })
              }
            />

            {planDraft && (
              <div className="research-plan-card">
                <div className="plan-card-head">
                  <h3>Research plan</h3>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() =>
                      setPlanDraft((cur) => (cur ? { ...cur, steps: [...cur.steps, ""] } : null))
                    }
                  >
                    <Plus size={15} />
                    <span>Add step</span>
                  </button>
                </div>
                <p className="plan-card-sub">Edit sub-questions before VerifyLens searches and reads sources:</p>
                <div className="plan-steps-edit">
                  {planDraft.steps.map((step, i) => (
                    <div key={i} className="plan-step-row">
                      <input
                        type="text"
                        aria-label={`Research step ${i + 1}`}
                        value={step}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPlanDraft((cur) =>
                            cur
                              ? { ...cur, steps: cur.steps.map((s, idx) => (idx === i ? val : s)) }
                              : null,
                          );
                        }}
                      />
                      {planDraft.steps.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="Remove step"
                          onClick={() =>
                            setPlanDraft((cur) =>
                              cur ? { ...cur, steps: cur.steps.filter((_, idx) => idx !== i) } : null,
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="plan-card-actions">
                  <button type="button" className="btn-ghost" onClick={() => setPlanDraft(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() =>
                      void submitChat({
                        text: planDraft.query,
                        researchPlan: planDraft.steps.filter((s) => s.trim()),
                        overrideDeepResearch: true,
                      })
                    }
                  >
                    Start research
                  </button>
                </div>
              </div>
            )}

            {interruptReason && <HitlBanner reason={interruptReason} onDecision={(d, f) => void handleResume(d, f)} />}

            {error && (
              <div className="chat-error-banner" role="alert">
                <span>{error}</span>
                {pendingMessageId && (
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={() => void submitChat({ text: question, messageId: pendingMessageId })}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <div className="pinned-composer">
              <Composer
                value={question}
                onChange={setQuestion}
                onSend={() => void submitChat({ text: question })}
                onStop={stop}
                busy={busy || planning}
                disabled={Boolean(interruptReason)}
                attachments={attachments}
                onAttachFiles={(files) => addFiles(files, { corpusId: corpus || undefined, threadId: thread })}
                onRetryAttachment={(id) => retryAttachment(id, { corpusId: corpus || undefined, threadId: thread })}
                onRemoveAttachment={(id) => void removeAttachment(id)}
                webSearch={webSearch}
                onToggleWebSearch={() => setWebSearch((v) => !v)}
                verifyMode={verifyMode}
                onToggleVerifyMode={() => setVerifyMode((v) => !v)}
                deepResearch={deepResearch}
                onToggleDeepResearch={() => setDeepResearch((v) => !v)}
                webSearchAvailable={Boolean(config?.web_search_available ?? true)}
              />
            </div>
          </>
        )}
      </main>

      <RightPanel
        open={rightPanelOpen}
        onClose={() => setRightPanelOpen(false)}
        citations={panelCitations}
        verdicts={panelVerdicts}
        activeCitation={activeCitation}
        onSelectCitation={setActiveCitation}
      />

      {isDragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">
            <UploadCloud size={36} />
            <strong>Drop files to attach to this chat</strong>
            <span>PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, PNG, JPG, WEBP</span>
          </div>
        </div>
      )}

      <InputDialog
        open={Boolean(renameTarget)}
        title="Rename chat"
        label="Chat title"
        initialValue={renameTarget?.title || ""}
        confirmLabel="Save"
        onCancel={() => setRenameTarget(null)}
        onConfirm={async (nextTitle) => {
          if (!renameTarget) return;
          const targetId = renameTarget.thread_id;
          setRenameTarget(null);
          try {
            await api(`/api/v1/threads/${targetId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ title: nextTitle }),
            });
            await reload();
          } catch (cause) {
            setError(errorMessage(cause));
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete chat"
        message={`Delete "${deleteTarget?.title || "Untitled chat"}"? This removes the conversation history.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const targetId = deleteTarget.thread_id;
          setDeleteTarget(null);
          try {
            await api(`/api/v1/threads/${targetId}`, { method: "DELETE" });
            if (targetId === thread) startNewChat();
            await reload();
          } catch (cause) {
            setError(errorMessage(cause));
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(docDeleteTarget)}
        title="Remove file"
        message={`Remove "${docDeleteTarget?.filename}" from this collection?`}
        confirmLabel="Remove"
        onCancel={() => setDocDeleteTarget(null)}
        onConfirm={async () => {
          if (!docDeleteTarget) return;
          const docId = docDeleteTarget.id;
          setDocDeleteTarget(null);
          try {
            await api(`/api/v1/docs/${docId}`, { method: "DELETE" });
            await loadCorpusDocs(corpus);
            await reload();
          } catch (cause) {
            setError(errorMessage(cause));
          }
        }}
      />

      <LibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        corpora={corpora}
        activeCorpusId={corpus}
        documents={documents}
        onSelectCorpus={(id) => void selectCollection(id)}
        onCreateCorpus={async (name) => {
          const created = await api<Corpus>("/api/v1/corpora", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name }),
          });
          await reload();
          await selectCollection(created.id);
        }}
        onUploadToCorpus={async (files, targetCorpusId) => {
          for (const file of Array.from(files)) {
            await uploadDocument(file, { corpusId: targetCorpusId }, () => {});
          }
          window.setTimeout(() => void loadCorpusDocs(targetCorpusId), 800);
          void reload();
        }}
        onReindexDoc={async (doc) => {
          await api(`/api/v1/docs/${doc.id}/reindex`, { method: "POST" });
          void loadCorpusDocs(corpus);
        }}
        onDeleteDoc={(doc) => setDocDeleteTarget(doc)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onChangeTheme={setTheme}
        requireHumanReview={requireHumanReview}
        onChangeHumanReview={setRequireHumanReview}
        config={config}
        apiReady={apiReady}
        user={user}
        onSaveApiKey={(token) => {
          void loginWithApiKey(token);
          setSettingsOpen(false);
        }}
        onLogout={() => {
          setSettingsOpen(false);
          void logout();
        }}
      />
    </div>
  );
}
