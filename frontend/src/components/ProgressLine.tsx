import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import type { ProgressStep } from "../hooks/useChatStream";

export function ProgressLine({ steps, busy }: { steps: ProgressStep[]; busy: boolean }) {
  const [expanded, setExpanded] = useState(false);
  if (!steps.length && !busy) return null;

  const active = [...steps].reverse().find((step) => step.state === "running");
  const latest = steps.at(-1);
  const label = active?.detail || latest?.detail || "Thinking…";

  return (
    <div className="progress-line-wrap" aria-live="polite">
      <button
        type="button"
        className="progress-line-toggle"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        {busy ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} className="progress-done-icon" />}
        <span className="progress-line-label">{label}</span>
        {steps.length > 0 && (
          <span className="progress-line-chevron">
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        )}
      </button>
      {expanded && steps.length > 0 && (
        <ul className="progress-steps-list">
          {steps.map((step) => (
            <li key={step.node} className={`progress-step ${step.state}`}>
              <span className="step-dot" />
              <span>{step.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
