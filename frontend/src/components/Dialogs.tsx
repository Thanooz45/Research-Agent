import { useEffect, useState } from "react";
import { FolderPlus, KeyRound, RefreshCw, Trash2, Upload, X } from "lucide-react";
import type { AppConfig, AuthUser, Corpus, Document } from "../types/contracts";
import type { ThemeChoice } from "../hooks/useTheme";
import { getStoredToken } from "../lib/api";

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
        <header className="modal-head">
          <h2 id="modal-heading">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}

export function InputDialog({
  open,
  title,
  label,
  initialValue,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  label: string;
  initialValue: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}) {
  const [val, setVal] = useState(initialValue);
  useEffect(() => {
    setVal(initialValue);
  }, [initialValue, open]);

  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (val.trim()) onConfirm(val.trim());
        }}
        className="dialog-form"
      >
        <label className="field-label">
          <span>{label}</span>
          <input type="text" autoFocus value={val} onChange={(e) => setVal(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={!val.trim()}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="dialog-form">
        <p className="dialog-message">{message}</p>
        <div className="dialog-actions">
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function LibraryModal({
  open,
  onClose,
  corpora,
  activeCorpusId,
  documents,
  onSelectCorpus,
  onCreateCorpus,
  onUploadToCorpus,
  onReindexDoc,
  onDeleteDoc,
}: {
  open: boolean;
  onClose: () => void;
  corpora: Corpus[];
  activeCorpusId: string;
  documents: Document[];
  onSelectCorpus: (id: string) => void;
  onCreateCorpus: (name: string) => Promise<void>;
  onUploadToCorpus: (files: FileList, corpusId: string) => void;
  onReindexDoc: (doc: Document) => void;
  onDeleteDoc: (doc: Document) => void;
}) {
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  return (
    <Modal open={open} title="Library collections" onClose={onClose}>
      <div className="library-modal">
        <p className="library-hint">
          Attach files directly in any chat without setup, or group reusable documents into a named Library collection.
        </p>

        <form
          className="library-create-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newName.trim() || creating) return;
            setCreating(true);
            try {
              await onCreateCorpus(newName.trim());
              setNewName("");
            } finally {
              setCreating(false);
            }
          }}
        >
          <input
            type="text"
            aria-label="New collection name"
            placeholder="New collection name…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={!newName.trim() || creating}>
            <FolderPlus size={16} />
            <span>Create</span>
          </button>
        </form>

        <div className="library-list">
          <button
            type="button"
            className={`library-item ${activeCorpusId === "" ? "selected" : ""}`}
            onClick={() => onSelectCorpus("")}
          >
            <span>No shared collection (use chat attachments only)</span>
          </button>
          {corpora.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`library-item ${activeCorpusId === c.id ? "selected" : ""}`}
              onClick={() => onSelectCorpus(c.id)}
            >
              <strong>{c.name}</strong>
              <span>{c.document_count ?? 0} files</span>
            </button>
          ))}
        </div>

        {activeCorpusId && (
          <div className="library-docs">
            <div className="library-docs-head">
              <h3>Files in selected collection</h3>
              <label className="btn-outline upload-inline-btn">
                <Upload size={15} />
                <span>Add files</span>
                <input
                  type="file"
                  hidden
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) onUploadToCorpus(e.target.files, activeCorpusId);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {documents.length === 0 ? (
              <p className="panel-empty">No files in this collection yet.</p>
            ) : (
              <ul className="library-doc-list">
                {documents.map((doc) => (
                  <li key={doc.id} className="library-doc-row">
                    <div>
                      <strong>{doc.filename}</strong>
                      <span className={`doc-status-badge status-${doc.status}`}>{doc.status}</span>
                    </div>
                    <div className="library-doc-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Re-index ${doc.filename}`}
                        onClick={() => onReindexDoc(doc)}
                      >
                        <RefreshCw size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        aria-label={`Remove ${doc.filename}`}
                        onClick={() => onDeleteDoc(doc)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function SettingsModal({
  open,
  onClose,
  theme,
  onChangeTheme,
  requireHumanReview,
  onChangeHumanReview,
  config,
  apiReady,
  user,
  onSaveApiKey,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  theme: ThemeChoice;
  onChangeTheme: (choice: ThemeChoice) => void;
  requireHumanReview: boolean;
  onChangeHumanReview: (val: boolean) => void;
  config: AppConfig | null;
  apiReady: boolean | null;
  user: AuthUser | null;
  onSaveApiKey: (key: string) => void;
  onLogout: () => void;
}) {
  const [tokenInput, setTokenInput] = useState(() => getStoredToken());

  return (
    <Modal open={open} title="Settings" onClose={onClose}>
      <div className="settings-modal">
        <section className="settings-section">
          <h3>Appearance</h3>
          <div className="segmented-control" role="group" aria-label="Theme">
            {(["system", "light", "dark"] as ThemeChoice[]).map((option) => (
              <button
                key={option}
                type="button"
                className={theme === option ? "active" : ""}
                onClick={() => onChangeTheme(option)}
              >
                {option[0].toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
        </section>

        <section className="settings-section">
          <h3>Verification behavior</h3>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={requireHumanReview}
              onChange={(e) => onChangeHumanReview(e.target.checked)}
            />
            <div>
              <strong>Pause for human review on contradicted claims</strong>
              <span>When off, conflicting claims are shown directly in the answer without blocking chat.</span>
            </div>
          </label>
        </section>

        <section className="settings-section">
          <h3>Workspace &amp; Developer Status</h3>
          <div className="status-grid">
            <div>
              <span>Backend status</span>
              <strong>{apiReady === false ? "Offline" : apiReady === true ? "Online" : "Checking…"}</strong>
            </div>
            <div>
              <span>Providers configured</span>
              <strong>{config?.provider_keys.length ? config.provider_keys.join(", ") : "None detected"}</strong>
            </div>
            <div>
              <span>Web search</span>
              <strong>{config?.web_search_available ? "Available" : "Unavailable"}</strong>
            </div>
          </div>

          <label className="field-label">
            <span>Workspace API token (optional override)</span>
            <div className="token-row">
              <input
                type="password"
                value={tokenInput}
                placeholder="Paste bearer API token"
                onChange={(e) => setTokenInput(e.target.value)}
              />
              <button
                type="button"
                className="btn-outline"
                onClick={() => onSaveApiKey(tokenInput)}
              >
                Apply
              </button>
            </div>
          </label>
        </section>

        {user && (
          <section className="settings-section settings-account">
            <div>
              <strong>{user.name}</strong>
              <span>{user.email || user.tenant_id}</span>
            </div>
            <button type="button" className="btn-outline" onClick={onLogout}>
              Sign out
            </button>
          </section>
        )}
      </div>
    </Modal>
  );
}

export function AuthScreen({
  onLogin,
  onRegister,
  onApiKeyLogin,
  error,
}: {
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (name: string, email: string, password: string) => Promise<void>;
  onApiKeyLogin: (token: string) => Promise<void>;
  error: string;
}) {
  const [tab, setTab] = useState<"login" | "register" | "apikey">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError("");
    setSubmitting(true);
    try {
      if (tab === "login") {
        await onLogin(email, password);
      } else if (tab === "register") {
        await onRegister(name, email, password);
      } else {
        await onApiKeyLogin(apiKey);
      }
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">
          <span className="brand-badge">V</span>
          <h1>VerifyLens</h1>
        </div>
        <p className="auth-subtitle">Sign in to access your chats, files, and verified research.</p>

        <div className="segmented-control" role="tablist">
          <button type="button" className={tab === "login" ? "active" : ""} onClick={() => setTab("login")}>
            Sign in
          </button>
          <button type="button" className={tab === "register" ? "active" : ""} onClick={() => setTab("register")}>
            Create account
          </button>
          <button type="button" className={tab === "apikey" ? "active" : ""} onClick={() => setTab("apikey")}>
            API key
          </button>
        </div>

        <form onSubmit={handleSubmit} className="dialog-form">
          {tab === "register" && (
            <label className="field-label">
              <span>Name</span>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
            </label>
          )}

          {tab !== "apikey" ? (
            <>
              <label className="field-label">
                <span>Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <label className="field-label">
                <span>Password</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />
              </label>
            </>
          ) : (
            <label className="field-label">
              <span>Workspace API key</span>
              <div className="token-row">
                <KeyRound size={16} />
                <input
                  type="password"
                  required
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Enter your workspace bearer key"
                />
              </div>
            </label>
          )}

          {(localError || error) && (
            <div className="auth-error" role="alert">
              {localError || error}
            </div>
          )}

          <button type="submit" className="btn-primary full-width" disabled={submitting}>
            {submitting
              ? "Please wait…"
              : tab === "login"
                ? "Sign in"
                : tab === "register"
                  ? "Create account"
                  : "Continue with key"}
          </button>
        </form>
      </section>
    </main>
  );
}
