"use client";

import { useEffect, useState } from "react";
import { authHeaders, base } from "../lib/api";
import type { Citation } from "../types/contracts";

export function SourcePreview({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!citation.doc_id) return;
    const controller = new AbortController();
    let objectUrl = "";
    fetch(`${base}/api/v1/docs/${citation.doc_id}/source`, { headers: authHeaders(), signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          let message = `Could not open the source (${response.status}).`;
          try { const body = await response.json() as { detail?: string }; message = body.detail || message; } catch { /* use the status message */ }
          throw new Error(message);
        }
        return response.blob();
      })
      .then((blob) => { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not open the source."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [citation.doc_id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="source-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="source-modal" role="dialog" aria-modal="true" aria-labelledby="source-modal-title">
        <header className="source-modal-head"><div><small>SOURCE EVIDENCE</small><h2 id="source-modal-title">{citation.title}</h2><p>{citation.page ? `Page ${citation.page} · ` : ""}{citation.citation_id}</p></div><button type="button" className="modal-close" aria-label="Close source preview" onClick={onClose}>×</button></header>
        <div className="source-modal-body">
          <div className="source-viewer">
            {loading && <p className="source-loading">Opening source…</p>}
            {error && <p className="source-error" role="alert">{error}</p>}
            {url && <iframe title={`Source ${citation.title}, page ${citation.page || 1}`} src={`${url}#page=${citation.page || 1}&view=FitH`} />}
          </div>
          <aside className="quoted-evidence"><small>HIGHLIGHTED CITATION · PAGE {citation.page || "—"}</small><h3>{citation.title}</h3><mark>{citation.quote}</mark><p>This is the exact passage attached to this claim.</p></aside>
        </div>
      </section>
    </div>
  );
}
