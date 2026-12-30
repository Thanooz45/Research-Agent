import { useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import type { Citation, ClaimVerdict } from "../types/contracts";

export function VerdictLedger({
  verdicts,
  onOpenCitation,
}: {
  verdicts: ClaimVerdict[];
  onOpenCitation: (citation: Citation) => void;
}) {
  const [filter, setFilter] = useState("all");
  const supported = verdicts.some((v) => v.status === "supported");
  const contradicted = verdicts.some((v) => v.status === "contradicted");
  const filtered = verdicts.filter((v) => filter === "all" || v.status === filter);

  return (
    <div className="verdict-ledger">
      {supported && contradicted && (
        <p className="conflict-banner">
          Conflicting evidence detected. Both supported and contradicted claims are shown below.
        </p>
      )}
      <div className="ledger-filters" role="group" aria-label="Filter claims">
        {["all", "supported", "contradicted", "unverified"].map((value) => (
          <button
            key={value}
            type="button"
            className={`filter-pill ${filter === value ? "active" : ""}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value}
          </button>
        ))}
      </div>

      {filtered.map((verdict) => (
        <article className={`verdict-card status-${verdict.status}`} key={verdict.claim_id}>
          <div className="verdict-card-head">
            <span className={`verdict-badge status-${verdict.status}`}>{verdict.status}</span>
            <span className="verdict-confidence">{Math.round(verdict.confidence * 100)}% confidence</span>
          </div>
          <p className="verdict-claim">{verdict.claim}</p>
          <p className="verdict-rationale">{verdict.rationale}</p>
          {verdict.citations.map((citation) => (
            <div className="verdict-citation" key={citation.citation_id}>
              {citation.doc_id ? (
                <button
                  type="button"
                  className="source-item-btn"
                  onClick={() => onOpenCitation(citation)}
                >
                  <FileText size={14} />
                  <span>
                    [{citation.citation_id}] {citation.title}
                    {citation.location_label ? ` · ${citation.location_label}` : citation.page ? ` · Page ${citation.page}` : ""}
                  </span>
                </button>
              ) : (
                citation.source_url && (
                  <a className="source-item-btn" href={citation.source_url} target="_blank" rel="noreferrer noopener">
                    <ExternalLink size={14} />
                    <span>
                      [{citation.citation_id}] {citation.title}
                    </span>
                  </a>
                )
              )}
              <blockquote className="verdict-quote">{citation.quote}</blockquote>
            </div>
          ))}
        </article>
      ))}

      {verdicts.length === 0 && (
        <p className="panel-empty">
          Enable Verify mode when sending a message to inspect a claim-by-claim verification ledger.
        </p>
      )}
    </div>
  );
}
