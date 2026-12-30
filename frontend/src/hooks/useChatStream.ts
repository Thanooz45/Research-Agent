import { useCallback, useRef, useState } from "react";
import { authHeaders, base } from "../lib/api";
import { readSSE } from "../lib/sse";
import type { ClaimVerdict, VerificationReport } from "../types/contracts";

export type ProgressStep = {
  node: string;
  state: "running" | "done";
  detail: string;
};

export function useChatStream() {
  const controllerRef = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [progressSteps, setProgressSteps] = useState<ProgressStep[]>([]);
  const [liveVerdicts, setLiveVerdicts] = useState<ClaimVerdict[]>([]);
  const [interruptReason, setInterruptReason] = useState("");
  const [error, setError] = useState("");

  const stop = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
    setBusy(false);
  }, []);

  const resetLive = useCallback(() => {
    setStreamingAnswer("");
    setProgressSteps([]);
    setLiveVerdicts([]);
    setInterruptReason("");
    setError("");
  }, []);

  const runStream = useCallback(
    async (
      url: string,
      body: Record<string, unknown>,
      onReport: (report: VerificationReport) => void,
    ): Promise<boolean> => {
      const controller = new AbortController();
      controllerRef.current = controller;
      setBusy(true);
      setStreamingAnswer("");
      setProgressSteps([]);
      setLiveVerdicts([]);
      setInterruptReason("");
      setError("");

      let failed = false;
      try {
        const response = await fetch(`${base}${url}`, {
          method: "POST",
          credentials: "include",
          signal: controller.signal,
          headers: { ...authHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const text = await response.text();
          let msg = text || response.statusText;
          try {
            const parsed = JSON.parse(text) as { detail?: string };
            if (parsed.detail) msg = parsed.detail;
          } catch {
            // keep text
          }
          throw new Error(msg);
        }

        for await (const ev of readSSE(response)) {
          const data = ev.data;
          if (ev.event === "token" && typeof data.delta === "string") {
            setStreamingAnswer((cur) => cur + data.delta);
          } else if (ev.event === "node_status" && typeof data.node === "string") {
            const nextStep: ProgressStep = {
              node: data.node,
              state: data.state === "done" ? "done" : "running",
              detail: typeof data.detail === "string" && data.detail ? data.detail : data.node.replaceAll("_", " "),
            };
            setProgressSteps((cur) => {
              const idx = cur.findIndex((s) => s.node === nextStep.node);
              if (idx >= 0) {
                const copy = [...cur];
                copy[idx] = nextStep;
                return copy;
              }
              return [...cur, nextStep];
            });
          } else if (ev.event === "verdict") {
            const v = data as unknown as ClaimVerdict;
            setLiveVerdicts((cur) => [...cur.filter((old) => old.claim_id !== v.claim_id), v]);
          } else if (ev.event === "interrupt") {
            setInterruptReason(typeof data.reason === "string" ? data.reason : "Human review required");
          } else if (ev.event === "error") {
            failed = true;
            setError(typeof data.message === "string" ? data.message : "Request failed.");
          } else if (ev.event === "report") {
            const report = data as unknown as VerificationReport;
            onReport(report);
            setStreamingAnswer("");
          }
        }
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") {
          return false;
        }
        failed = true;
        setError(
          cause instanceof TypeError
            ? `Cannot reach the API at ${base}. Start the backend and try again.`
            : cause instanceof Error
              ? cause.message
              : "Request failed. Please retry.",
        );
      } finally {
        controllerRef.current = null;
        setBusy(false);
      }
      return !failed;
    },
    [],
  );

  return {
    busy,
    streamingAnswer,
    progressSteps,
    liveVerdicts,
    interruptReason,
    setInterruptReason,
    error,
    setError,
    runStream,
    stop,
    resetLive,
  };
}
