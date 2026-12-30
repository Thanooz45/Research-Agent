import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  BookOpen,
  Check,
  Copy,
  Download,
  Pencil,
  RotateCcw,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type { Citation, ClaimVerdict, Message } from "../types/contracts";
import type { ProgressStep } from "../hooks/useChatStream";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { ProgressLine } from "./ProgressLine";

type MessageListProps = {
  messages: Message[];
  streamingAnswer: string;
  busy: boolean;
  progressSteps: ProgressStep[];
  liveVerdicts: ClaimVerdict[];
  onOpenCitation: (citation: Citation, message: Message) => void;
  onOpenSources: (message: Message) => void;
  onCopy: (text: string) => void;
  onRegenerate: () => void;
  onEditMessage: (message: Message, nextContent: string) => void;
  onFeedback: (messageId: string, feedback: "up" | "down" | null) => void;
  onSelectSuggestion: (question: string) => void;
  onExportMessage: (message: Message, format: "md" | "pdf") => void;
};

export function MessageList({
  messages,
  streamingAnswer,
  busy,
  progressSteps,
  liveVerdicts,
  onOpenCitation,
  onOpenSources,
  onCopy,
  onRegenerate,
  onEditMessage,
  onFeedback,
  onSelectSuggestion,
  onExportMessage,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);
  const [showJumpButton, setShowJumpButton] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editDraft, setEditDraft] = useState("");
  const [exportMenuId, setExportMenuId] = useState("");

  function handleScroll() {
    const el = containerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    autoScrollRef.current = nearBottom;
    setShowJumpButton(!nearBottom);
  }

  function jumpToLatest() {
    const el = containerRef.current;
    if (!el) return;
    autoScrollRef.current = true;
    setShowJumpButton(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !autoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, streamingAnswer, progressSteps]);

  function copyWithBadge(id: string, text: string) {
    onCopy(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? "" : cur)), 1600);
  }

  const lastAssistantIdx = messages.reduce((acc, m, idx) => (m.role === "assistant" ? idx : acc), -1);

  return (
    <div className="conversation-scroll" ref={containerRef} onScroll={handleScroll}>
      <div className="conversation-inner">
        {messages.map((message, index) => {
          const key = message.id || `msg-${index}`;
          const isEditing = editingId === key;
          const citations = message.citations || [];
          const verdicts = message.verdicts || [];
          const hasSources = citations.length > 0 || verdicts.length > 0;

          if (message.role === "user") {
            return (
              <div className="msg-row msg-row-user" key={key}>
                {isEditing ? (
                  <div className="user-edit-box">
                    <textarea
                      aria-label="Edit message"
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={3}
                    />
                    <div className="user-edit-actions">
                      <button type="button" className="btn-ghost" onClick={() => setEditingId("")}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => {
                          if (editDraft.trim()) {
                            onEditMessage(message, editDraft.trim());
                            setEditingId("");
                          }
                        }}
                      >
                        Save &amp; resend
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="user-bubble-group">
                    <div className="user-bubble">{message.content}</div>
                    {!busy && (
                      <button
                        type="button"
                        className="msg-edit-trigger"
                        aria-label="Edit and resend message"
                        title="Edit and resend"
                        onClick={() => {
                          setEditingId(key);
                          setEditDraft(message.content);
                        }}
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          }

          return (
            <article className="msg-row msg-row-assistant" key={key}>
              {message.general_knowledge && citations.length === 0 && (
                <div className="knowledge-badge" title="Generated from general model knowledge rather than an attached source">
                  <Sparkles size={13} />
                  <span>General knowledge · not from attached sources</span>
                </div>
              )}

              <MarkdownRenderer
                content={message.content}
                citations={citations}
                onOpenCitation={(cit) => onOpenCitation(cit, message)}
              />

              {message.suggested_questions && message.suggested_questions.length > 0 && (
                <div className="suggested-questions" aria-label="Suggested questions">
                  {message.suggested_questions.map((q) => (
                    <button key={q} type="button" className="suggestion-pill" onClick={() => onSelectSuggestion(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              )}

              <div className="assistant-actions">
                <button
                  type="button"
                  className="action-btn"
                  onClick={() => copyWithBadge(key, message.content)}
                  aria-label="Copy answer"
                  title="Copy"
                >
                  {copiedId === key ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copiedId === key ? "Copied" : "Copy"}</span>
                </button>

                {index === lastAssistantIdx && !busy && (
                  <button
                    type="button"
                    className="action-btn"
                    onClick={onRegenerate}
                    aria-label="Regenerate response"
                    title="Regenerate"
                  >
                    <RotateCcw size={15} />
                    <span>Regenerate</span>
                  </button>
                )}

                {hasSources && (
                  <button
                    type="button"
                    className="action-btn action-btn-accent"
                    onClick={() => onOpenSources(message)}
                  >
                    <BookOpen size={15} />
                    <span>
                      Sources ({citations.length || verdicts.length})
                    </span>
                  </button>
                )}

                {message.id && (
                  <>
                    <button
                      type="button"
                      className={`action-btn icon-only ${message.feedback === "up" ? "active-up" : ""}`}
                      aria-label="Thumbs up"
                      aria-pressed={message.feedback === "up"}
                      onClick={() => onFeedback(message.id!, message.feedback === "up" ? null : "up")}
                    >
                      <ThumbsUp size={15} />
                    </button>
                    <button
                      type="button"
                      className={`action-btn icon-only ${message.feedback === "down" ? "active-down" : ""}`}
                      aria-label="Thumbs down"
                      aria-pressed={message.feedback === "down"}
                      onClick={() => onFeedback(message.id!, message.feedback === "down" ? null : "down")}
                    >
                      <ThumbsDown size={15} />
                    </button>
                  </>
                )}

                <div className="export-dropdown">
                  <button
                    type="button"
                    className="action-btn"
                    aria-label="Export answer"
                    onClick={() => setExportMenuId((cur) => (cur === key ? "" : key))}
                  >
                    <Download size={15} />
                    <span>Export</span>
                  </button>
                  {exportMenuId === key && (
                    <div className="export-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExportMenuId("");
                          onExportMessage(message, "md");
                        }}
                      >
                        Markdown (.md)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExportMenuId("");
                          onExportMessage(message, "pdf");
                        }}
                      >
                        PDF (.pdf)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}

        {(busy || streamingAnswer) && (
          <div className="msg-row msg-row-assistant live-stream">
            <ProgressLine steps={progressSteps} busy={busy} />
            {streamingAnswer ? (
              <MarkdownRenderer content={streamingAnswer} />
            ) : (
              busy && (
                <div className="typing-dots" aria-label="Generating answer">
                  <span />
                  <span />
                  <span />
                </div>
              )
            )}
            {liveVerdicts.length > 0 && (
              <p className="live-verdict-hint">
                Verified {liveVerdicts.length} claim{liveVerdicts.length === 1 ? "" : "s"} so far…
              </p>
            )}
          </div>
        )}
      </div>

      {showJumpButton && (
        <button type="button" className="jump-latest-btn" onClick={jumpToLatest}>
          <ArrowDown size={15} />
          <span>Jump to latest</span>
        </button>
      )}
    </div>
  );
}
