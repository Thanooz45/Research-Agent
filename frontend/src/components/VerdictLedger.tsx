"use client";

import { useState } from "react";
import type { Citation, ClaimVerdict } from "../types/contracts";

export function VerdictLedger({ verdicts, onOpenCitation }: { verdicts: ClaimVerdict[]; onOpenCitation: (citation: Citation) => void }) {
  const [filter, setFilter] = useState("all");
  const supported = verdicts.some((verdict) => verdict.status === "supported");
  const contradicted = verdicts.some((verdict) => verdict.status === "contradicted");
  return (
    <section>
      <h2>Verification</h2>
      {supported && contradicted && <p className="conflict-note">Conflicting evidence found. Supported and contradicted claims are both shown below.</p>}
      <nav>{["all", "supported", "contradicted", "unverified"].map((value) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</nav>
      {verdicts.filter((verdict) => filter === "all" || verdict.status === filter).map((verdict) => (
        <article className={`claim claim-${verdict.status}`} key={verdict.claim_id}>
          <b>{verdict.status}</b>
          <p>{verdict.claim}</p>
          <small>{Math.round(verdict.confidence * 100)}% confidence · {verdict.rationale}</small>
          {verdict.citations.map((citation) => (
            <div className="citation" key={citation.citation_id}>
              {citation.doc_id ? (
                <button className="citation-link" type="button" onClick={() => onOpenCitation(citation)}>
                  <span>[{citation.citation_id}] {citation.title}{citation.page ? ` · page ${citation.page}` : ""}</span><i>↗</i>
                </button>
              ) : (
                <div className="citation-link"><span>[{citation.citation_id}] {citation.title}</span><i>Web source</i></div>
              )}
              <blockquote>{citation.quote}</blockquote>
              {citation.source_kind === "mcp" && citation.source_url && <a href={citation.source_url} target="_blank" rel="noreferrer">Open source website ↗</a>}
            </div>
          ))}
        </article>
      ))}
      {verdicts.length === 0 && <p className="ledger-empty">Verified claims and source quotes will appear here.</p>}
    </section>
  );
}
