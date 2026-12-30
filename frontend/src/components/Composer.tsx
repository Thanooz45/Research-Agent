import { useEffect, useRef } from "react";
import {
  ArrowUp,
  CheckCircle2,
  Compass,
  FileText,
  Globe,
  Loader2,
  Paperclip,
  RotateCw,
  ShieldCheck,
  Square,
  X,
  AlertCircle,
} from "lucide-react";
import type { AttachmentUpload } from "../types/contracts";

const ACCEPTED_FILES =
  ".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,text/markdown,text/csv,image/png,image/jpeg,image/webp";

type ComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  disabled?: boolean;
  placeholder?: string;
  attachments: AttachmentUpload[];
  onAttachFiles: (files: FileList | File[]) => void;
  onRetryAttachment: (localId: string) => void;
  onRemoveAttachment: (localId: string) => void;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  verifyMode: boolean;
  onToggleVerifyMode: () => void;
  deepResearch: boolean;
  onToggleDeepResearch: () => void;
  webSearchAvailable: boolean;
  centered?: boolean;
};

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
  disabled,
  placeholder,
  attachments,
  onAttachFiles,
  onRetryAttachment,
  onRemoveAttachment,
  webSearch,
  onToggleWebSearch,
  verifyMode,
  onToggleVerifyMode,
  deepResearch,
  onToggleDeepResearch,
  webSearchAvailable,
  centered = false,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const hasReadyOrPendingFiles = attachments.some((a) => a.status !== "failed");
  const canSend = !busy && !disabled && (value.trim().length > 0 || hasReadyOrPendingFiles);

  function handlePaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = event.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length) {
      event.preventDefault();
      onAttachFiles(pastedImages);
    }
  }

  return (
    <form
      className={`composer-card ${centered ? "composer-centered" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSend();
      }}
    >
      {attachments.length > 0 && (
        <div className="attachment-chips" aria-label="Attached files">
          {attachments.map((att) => (
            <div key={att.localId} className={`attachment-chip status-${att.status}`}>
              {att.previewUrl ? (
                <img src={att.previewUrl} alt="" className="chip-thumb" />
              ) : (
                <FileText size={16} className="chip-icon" />
              )}
              <div className="chip-meta">
                <span className="chip-name" title={att.filename}>
                  {att.filename}
                </span>
                <span className="chip-status">
                  {att.status === "uploading" && `Uploading ${att.progress}%`}
                  {att.status === "processing" && "Indexing…"}
                  {att.status === "indexed" && "Ready"}
                  {att.status === "failed" && (att.error || "Failed")}
                </span>
              </div>
              {att.status === "uploading" || att.status === "processing" ? (
                <Loader2 size={14} className="spin chip-state-icon" />
              ) : att.status === "indexed" ? (
                <CheckCircle2 size={14} className="chip-ready-icon" />
              ) : (
                <button
                  type="button"
                  className="chip-action-btn"
                  onClick={() => onRetryAttachment(att.localId)}
                  aria-label={`Retry ${att.filename}`}
                  title="Retry"
                >
                  <RotateCw size={14} />
                </button>
              )}
              {att.status === "failed" && <AlertCircle size={14} className="chip-fail-icon" />}
              <button
                type="button"
                className="chip-action-btn"
                onClick={() => onRemoveAttachment(att.localId)}
                aria-label={`Remove ${att.filename}`}
                title="Remove"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={1}
        aria-label="Message VerifyLens"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onPaste={handlePaste}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (canSend) onSend();
          }
        }}
        placeholder={placeholder || "Ask anything, paste an image, or drop files…"}
      />

      <input
        ref={fileInputRef}
        type="file"
        hidden
        multiple
        accept={ACCEPTED_FILES}
        onChange={(e) => {
          if (e.target.files?.length) onAttachFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="composer-toolbar">
        <div className="composer-tools">
          <button
            type="button"
            className="tool-icon-btn"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach files"
            title="Attach PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, or images"
          >
            <Paperclip size={18} />
          </button>

          {webSearchAvailable && (
            <button
              type="button"
              className={`mode-pill ${webSearch ? "active" : ""}`}
              aria-pressed={webSearch}
              onClick={onToggleWebSearch}
              title="Include live web search"
            >
              <Globe size={15} />
              <span>Web search</span>
            </button>
          )}

          <button
            type="button"
            className={`mode-pill ${deepResearch ? "active" : ""}`}
            aria-pressed={deepResearch}
            onClick={onToggleDeepResearch}
            title="Multi-step research plan with web page reading"
          >
            <Compass size={15} />
            <span>Deep research</span>
          </button>

          <button
            type="button"
            className={`mode-pill ${verifyMode ? "active" : ""}`}
            aria-pressed={verifyMode}
            onClick={onToggleVerifyMode}
            title="Extract claims and verify verbatim source support"
          >
            <ShieldCheck size={15} />
            <span>Verify</span>
          </button>
        </div>

        <div className="composer-submit">
          {busy ? (
            <button type="button" className="stop-btn" onClick={onStop} aria-label="Stop generating">
              <Square size={14} fill="currentColor" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              className="send-btn"
              disabled={!canSend}
              aria-label="Send message"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
