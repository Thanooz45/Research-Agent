"use client";

import { useEffect, useRef, useState } from "react";
import type { Corpus, Document, Thread } from "../types/contracts";

type SidebarProps = {
  corpora: Corpus[];
  corpus: string;
  setCorpus: (value: string) => void;
  onUpload: (file: File) => void;
  uploadProgress: number;
  uploadStage: string;
  uploadNotice: { kind: "success" | "error"; text: string } | null;
  threads: Thread[];
  onNewThread: () => void;
  onSelectThread: (id: string) => void;
  onCreateCorpus: () => void;
  onReindexDocument: (document: Document) => void;
  onRemoveDocument: (document: Document) => void;
  processingDocumentId: string;
  activeThread: string;
  documents: Document[];
  uploading: boolean;
};

export function Sidebar({ corpora, corpus, setCorpus, onUpload, uploadProgress, uploadStage, uploadNotice, threads, onNewThread, onSelectThread, onCreateCorpus, onReindexDocument, onRemoveDocument, processingDocumentId, activeThread, documents, uploading }: SidebarProps) {
  const input = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState("");
  useEffect(() => setKey(localStorage.getItem("verifylens-key") || ""), []);

  return (
    <aside className="sidebar">
      <div className="brand"><span className="brand-icon">V</span><span>VerifyLens</span><small>RESEARCH</small></div>
      <button className="new-thread" onClick={onNewThread}><span>＋</span> New chat</button>
      <div className="side-section">
        <label htmlFor="corpus-picker">YOUR SOURCES</label>
        <select id="corpus-picker" value={corpus} onChange={(event) => setCorpus(event.target.value)}>
          <option value="">No collection selected</option>
          {corpora.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.document_count || 0}</option>)}
        </select>
        <div className="source-actions"><button onClick={onCreateCorpus}>＋ Collection</button><button disabled={!corpus || uploading} onClick={() => input.current?.click()}>{uploading ? "Adding…" : "↑ Add files"}</button></div>
        <input ref={input} hidden type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" onChange={(event) => { const file = event.target.files?.[0]; if (file) onUpload(file); event.target.value = ""; }} />
        {uploading && <div className="upload-progress" role="status" aria-live="polite"><div><span>{uploadStage}</span><b>{uploadProgress < 100 ? `${uploadProgress}%` : "…"}</b></div><progress max="100" value={uploadProgress} /></div>}
        {uploadNotice && <p className={`upload-notice ${uploadNotice.kind}`} role={uploadNotice.kind === "error" ? "alert" : "status"}>{uploadNotice.text}</p>}
        <div className="source-list">{documents.map((doc) => (
          <div className="doc-card" key={doc.id}>
            <div className="doc-row" title={doc.filename}><span>▤ {doc.filename}</span><i className={doc.status}>{doc.status}</i></div>
            {!doc.source_available && <small className="doc-note">Re-upload to enable source preview.</small>}
            <div className="doc-actions"><button disabled={processingDocumentId === doc.id} onClick={() => onReindexDocument(doc)}>{processingDocumentId === doc.id ? "Indexing…" : "↻ Re-index"}</button><button disabled={processingDocumentId === doc.id} onClick={() => onRemoveDocument(doc)}>Remove</button></div>
          </div>
        ))}{corpus && documents.length === 0 && !uploading && <p className="side-empty">No documents in this collection yet.</p>}</div>
      </div>
      <div className="side-section recent-section"><label>RECENT CHATS</label><div className="thread-list">{threads.map((item) => <button className={activeThread === item.thread_id ? "selected" : ""} key={item.thread_id} onClick={() => onSelectThread(item.thread_id)} title={item.title}><span>◷</span>{item.title || "Untitled research"}</button>)}{threads.length === 0 && <p className="side-empty">Your conversations will appear here.</p>}</div></div>
      <div className="sidebar-bottom"><div className="key-label">VerifyLens app token <span>(optional)</span></div><input aria-label="VerifyLens app token" type="password" placeholder="Uses the local app token automatically" value={key} onChange={(event) => { setKey(event.target.value); localStorage.setItem("verifylens-key", event.target.value); }} /><p>This is not your Gemini key. Model provider keys are read by the backend from .env.</p><div className="profile"><span>V</span><div><b>Private workspace</b><small>Local session</small></div><i>•••</i></div></div>
    </aside>
  );
}
