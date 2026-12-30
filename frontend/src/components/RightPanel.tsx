import { useEffect, useState } from "react";
import { ExternalLink, FileText, ShieldCheck, X } from "lucide-react";
import { api, authHeaders, base } from "../lib/api";
import type { Citation, ClaimVerdict } from "../types/contracts";
import { VerdictLedger } from "./VerdictLedger";

type PreviewSegment = {
  page: number;
  location_label: string;
  text: string;
};

type RightPanelProps = {
  open: boolean;
  onClose: () => void;
  citations: Citation[];
  verdicts: ClaimVerdict[];
  activeCitation: Citation | null;
  onSelectCitation: (citation: Citation) => void;
};

export function RightPanel({
  open,
  onClose,
  citations,
  verdicts,
  activeCitation,
  onSelectCitation,
}: RightPanelProps) {
  const [tab, setTab] = useState<"sources" | "ledger">("sources");
  const [blobUrl, setBlobUrl] = useState("");
  const [mimeType, setMimeType] = useState("");
  const [segments, setSegments] = useState<PreviewSegment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (verdicts.length > 0 && citations.length === 0 && !activeCitation) {
      setTab("ledger");
    } else if (activeCitation) {
      setTab("sources");
    }
  }, [activeCitation, citations.length, verdicts.length]);

  const currentCitation = activeCitation || citations[0] || null;

  useEffect(() => {
    if (!open || !currentCitation?.doc_id) {
      setBlobUrl("");
      setMimeType("");
      setSegments([]);
      setLoadError("");
      return;
    }

    const controller = new AbortController();
    let objectUrl = "";
    setLoading(true);
    setLoadError("");
    setBlobUrl("");
    setSegments([]);

    async function load() {
      try {
        const preview = await api<{
          mime_type: string;
          segments: PreviewSegment[];
        }>(`/api/v1/docs/${currentCitation!.doc_id}/preview`, { signal: controller.signal });
        setMimeType(preview.mime_type || "");
        setSegments(preview.segments || []);

        if (preview.mime_type === "application/pdf" || preview.mime_type?.startsWith("image/")) {
          const response = await fetch(`${base}/api/v1/docs/${currentCitation!.doc_id}/source`, {
            credentials: "include",
            headers: authHeaders(),
            signal: controller.signal,
          });
          if (!response.ok) {
            throw new Error(`Could not load source preview (${response.status})`);
          }
          const blob = await response.blob();
          objectUrl = URL.createObjectURL(blob);
          setBlobUrl(objectUrl);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setLoadError(cause instanceof Error ? cause.message : "Could not load source preview.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, currentCitation]);

  if (!open) return null;

  return (
    <aside className="right-panel" aria-label="Sources and verification">
      <div className="right-panel-head">
        <div className="panel-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "sources"}
            className={`panel-tab ${tab === "sources" ? "active" : ""}`}
            onClick={() => setTab("sources")}
          >
            <FileText size={15} />
            <span>Sources ({citations.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ledger"}
            className={`panel-tab ${tab === "ledger" ? "active" : ""}`}
            onClick={() => setTab("ledger")}
          >
            <ShieldCheck size={15} />
            <span>Claims ({verdicts.length})</span>
          </button>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel">
          <X size={18} />
        </button>
      </div>

      <div className="right-panel-body">
        {tab === "ledger" ? (
          <VerdictLedger
            verdicts={verdicts}
            onOpenCitation={(cit) => {
              onSelectCitation(cit);
              setTab("sources");
            }}
          />
        ) : (
          <div className="sources-pane">
            {citations.length > 0 && (
              <div className="source-pills" aria-label="Cited sources">
                {citations.map((c) => (
                  <button
                    key={c.citation_id}
                    type="button"
                    className={`source-pill ${currentCitation?.citation_id === c.citation_id ? "active" : ""}`}
                    onClick={() => onSelectCitation(c)}
                  >
                    <span>[{c.citation_id}]</span>
                    <span className="source-pill-title">{c.title}</span>
                  </button>
                ))}
              </div>
            )}

            {!currentCitation ? (
              <p className="panel-empty">Click any inline citation chip or Sources button to inspect evidence.</p>
            ) : (
              <div className="source-detail">
                <div className="source-detail-head">
                  <h3>{currentCitation.title}</h3>
                  <p className="source-detail-loc">
                    {currentCitation.location_label ||
                      (currentCitation.page ? `Page ${currentCitation.page}` : "Web source")}
                  </p>
                </div>

                <div className="quoted-passage">
                  <div className="quoted-label">Cited excerpt</div>
                  <mark>{currentCitation.quote}</mark>
                </div>

                {currentCitation.source_url && (
                  <a
                    href={currentCitation.source_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="btn-outline web-source-link"
                  >
                    <ExternalLink size={15} />
                    <span>Open original web page</span>
                  </a>
                )}

                {currentCitation.doc_id && (
                  <div className="doc-viewer-box">
                    {loading && <p className="panel-status">Loading document preview…</p>}
                    {loadError && <p className="panel-error">{loadError}</p>}

                    {!loading && !loadError && blobUrl && mimeType === "application/pdf" && (
                      <iframe
                        className="pdf-frame"
                        title={`${currentCitation.title} preview`}
                        src={`${blobUrl}#page=${currentCitation.page || 1}&view=FitH`}
                      />
                    )}

                    {!loading && !loadError && blobUrl && mimeType.startsWith("image/") && (
                      <img src={blobUrl} alt={currentCitation.title} className="image-preview" />
                    )}

                    {!loading && !loadError && !blobUrl && segments.length > 0 && (
                      <div className="segments-viewer">
                        {segments.map((seg, idx) => {
                          const isTarget =
                            seg.page === currentCitation.page ||
                            (currentCitation.location_label && seg.location_label === currentCitation.location_label);
                          return (
                            <div
                              key={`${seg.page}-${idx}`}
                              className={`segment-block ${isTarget ? "highlighted-segment" : ""}`}
                            >
                              <div className="segment-loc">{seg.location_label}</div>
                              <pre className="segment-text">{seg.text}</pre>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
