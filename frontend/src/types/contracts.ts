export type VerdictStatus = "supported" | "contradicted" | "unverified";
export type Citation = { citation_id:string; source_kind:"rag"|"mcp"; title:string; doc_id?:string|null; page?:number|null; chunk_id?:string|null; source_url?:string|null; quote:string; retrieved_at:string };
export type ClaimVerdict = { claim_id:string; claim:string; status:VerdictStatus; confidence:number; rationale:string; citations:Citation[] };
export type VerificationReport = { thread_id:string; query:string; answer_markdown:string; verdicts:ClaimVerdict[]; retries_used:number; budget_exhausted:boolean; total_tokens:number; latency_ms:number };
export type Corpus = { id: string; name: string; description?: string | null; document_count?: number };
export type Document = { id: string; filename: string; status: string; page_count?: number | null; source_available?: boolean };
export type Message = { role: "user" | "assistant"; content: string };
export type Thread = { thread_id: string; title: string; corpus_id?: string | null; updated_at?: string };
export type ThreadDetail = Thread & {
  messages?: Message[];
  latest_report?: VerificationReport | null;
  interrupted?: boolean;
  pending_verdicts?: ClaimVerdict[];
  interrupt_reason?: string;
};
