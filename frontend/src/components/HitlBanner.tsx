import { useState } from "react";

export function HitlBanner({
  reason,
  onDecision,
}: {
  reason: string;
  onDecision: (decision: string, feedback: string) => void;
}) {
  const [feedback, setFeedback] = useState("");
  return (
    <div className="hitl-card" role="region" aria-label="Human review required">
      <h3>Human review required</h3>
      <p>{reason}</p>
      <textarea
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        placeholder="Optional guidance for retry…"
      />
      <div className="hitl-actions">
        <button type="button" className="btn-primary" onClick={() => onDecision("approve", feedback)}>
          Approve
        </button>
        <button type="button" className="btn-outline" onClick={() => onDecision("retry", feedback)}>
          Retry
        </button>
        <button type="button" className="btn-ghost" onClick={() => onDecision("reject", feedback)}>
          Reject
        </button>
      </div>
    </div>
  );
}
