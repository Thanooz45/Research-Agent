import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Check,
  CheckCheck,
  FileSearch,
  FileText,
  Globe2,
  Layers3,
  Quote,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Workflow,
} from "lucide-react";

type LandingPageProps = { onLaunch: () => void };

export function LandingPage({ onLaunch }: LandingPageProps) {
  return (
    <main className="landing-page">
      <header className="landing-nav">
        <a className="landing-brand" href="#top" aria-label="VerifyLens home">
          <span className="landing-brand-mark">V<span>.</span></span>
          <span>verifylens</span>
        </a>
        <nav className="landing-nav-links" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#features">Features</a>
          <a href="#faq">FAQ</a>
        </nav>
        <button className="landing-nav-cta" onClick={onLaunch}>Open workspace <ArrowUpRight size={15} /></button>
      </header>

      <section className="landing-hero" id="top">
        <div className="landing-hero-copy">
          <div className="landing-eyebrow"><span className="eyebrow-dot" /> Research you can trace</div>
          <h1>Good answers<br />show their <em>work.</em></h1>
          <p className="landing-hero-description">
            Ask questions about your documents. VerifyLens finds the evidence, checks the claims, and links every answer back to its source.
          </p>
          <div className="landing-hero-actions">
            <button className="landing-primary-btn" onClick={onLaunch}>Try VerifyLens <ArrowRight size={17} /></button>
            <a className="landing-text-link" href="#how-it-works">See how it works <ArrowDown size={15} /></a>
          </div>
          <div className="landing-hero-note"><ShieldCheck size={15} /> Your sources stay in view, from question to answer.</div>
        </div>

        <div className="landing-preview-wrap" aria-label="Preview of an evidence-backed answer">
          <div className="preview-orbit orbit-one" /><div className="preview-orbit orbit-two" />
          <div className="research-preview">
            <div className="preview-topline"><div className="preview-app-title"><span className="preview-mark">V</span> VerifyLens <span className="preview-divider" /> <span>Research thread</span></div><span className="preview-live"><i /> EVIDENCE MODE</span></div>
            <div className="preview-question"><span className="preview-avatar">Y</span><p>What were the main findings in the quarterly report?</p></div>
            <div className="preview-answer">
              <div className="preview-answer-label"><Sparkles size={13} /> ANSWER</div>
              <p>The report shows revenue grew <strong>18% year over year</strong>, driven mainly by subscription renewals. Customer retention also increased to <strong>94%</strong>.<sup>[1]</sup></p>
              <div className="preview-source-quote"><Quote size={14} /><span>“Annual recurring revenue increased 18% compared with the prior year...”</span><b>PAGE 04</b></div>
            </div>
            <div className="preview-ledger-head"><span><ScanSearch size={14} /> CLAIM CHECK</span><span>2 claims</span></div>
            <div className="preview-claim-row"><span className="claim-check-icon"><Check size={13} /></span><span>Revenue grew 18% year over year</span><b>SUPPORTED</b></div>
            <div className="preview-claim-row"><span className="claim-check-icon"><Check size={13} /></span><span>Customer retention reached 94%</span><b>SUPPORTED</b></div>
            <div className="preview-footer"><FileText size={14} /> Quarterly-report.pdf <span>·</span> Page 4 <ArrowUpRight size={13} /></div>
          </div>
          <div className="preview-float-chip"><span className="float-chip-icon"><CheckCheck size={15} /></span><span><b>Source checked</b><small>Quote linked to page 4</small></span></div>
        </div>
      </section>

      <section className="landing-proof-strip" aria-label="Product capabilities">
        <span>BUILT FOR CLEARER RESEARCH</span>
        <div><FileSearch size={17} /> Document question answering</div>
        <div><BookOpenCheck size={17} /> Claim-level evidence</div>
        <div><Globe2 size={17} /> Optional web research</div>
      </section>

      <section className="landing-how section-wrap" id="how-it-works">
        <div className="section-heading"><div className="landing-eyebrow">A clearer path from source to answer</div><h2>Research, with the receipts attached.</h2><p>Go from a pile of documents to an answer you can inspect in a few steps.</p></div>
        <div className="landing-steps">
          <article className="landing-step"><span className="step-number">01</span><div className="step-icon"><Layers3 size={21} /></div><h3>Bring your sources</h3><p>Upload reports, notes, and other supported files. VerifyLens organizes them into searchable collections.</p></article>
          <article className="landing-step"><span className="step-number">02</span><div className="step-icon"><ScanSearch size={21} /></div><h3>Ask a real question</h3><p>Ask for a summary, compare documents, or check a specific claim against the material you provided.</p></article>
          <article className="landing-step"><span className="step-number">03</span><div className="step-icon"><ShieldCheck size={21} /></div><h3>Inspect the evidence</h3><p>Review the answer, claim verdicts, source quotes, and document locations together.</p></article>
        </div>
      </section>

      <section className="landing-feature-band" id="features"><div className="feature-band-inner">
        <div className="feature-band-copy"><div className="landing-eyebrow"><Workflow size={14} /> More than a chat window</div><h2>Every claim gets<br />a place in the ledger.</h2><p>Answers can sound certain even when the source is not. VerifyLens separates supported, contradicted, and unverified claims so you can see where the evidence holds and where it runs out.</p><button className="landing-light-btn" onClick={onLaunch}>Explore the workspace <ArrowRight size={16} /></button></div>
        <div className="feature-ledger-card"><div className="feature-ledger-title"><span><ScanSearch size={16} /> VERIFICATION LEDGER</span><span className="ledger-count">3 claims</span></div><div className="feature-ledger-item"><div><b>Subscription revenue increased year over year.</b><small>“Annual recurring revenue increased 18%...”</small></div><span className="ledger-status supported">Supported</span></div><div className="feature-ledger-item"><div><b>Every region exceeded its target.</b><small>The report lists two regions below target.</small></div><span className="ledger-status contradicted">Contradicted</span></div><div className="feature-ledger-item"><div><b>Next quarter revenue will exceed $5M.</b><small>No forecast found in the selected sources.</small></div><span className="ledger-status unverified">Unverified</span></div><div className="ledger-foot"><FileText size={14} /> Citations open the original source location</div></div>
      </div></section>

      <section className="landing-faq section-wrap" id="faq"><div className="section-heading"><div className="landing-eyebrow">A few useful details</div><h2>Made to be checked.</h2></div><div className="faq-grid"><article><h3>Does it work without documents?</h3><p>Yes. Use the workspace for general chat, or enable web search for research that needs outside sources.</p></article><article><h3>What does “unverified” mean?</h3><p>The available evidence did not confirm or contradict the claim. It is a signal to inspect the source or narrow your question.</p></article><article><h3>Can I return to a conversation?</h3><p>Threads and research reports are saved in the workspace, so you can revisit your work and continue asking questions.</p></article></div></section>

      <section className="landing-final-cta"><div className="final-cta-inner"><div className="landing-eyebrow">Bring a question. Bring a source.</div><h2>Make your next answer<br />easier to trust.</h2><button className="landing-primary-btn" onClick={onLaunch}>Open VerifyLens <ArrowRight size={17} /></button></div></section>
      <footer className="landing-footer"><a className="landing-brand" href="#top"><span className="landing-brand-mark">V<span>.</span></span><span>verifylens</span></a><span>Research with evidence you can inspect.</span><a href="#top">Back to top ↑</a></footer>
    </main>
  );
}
