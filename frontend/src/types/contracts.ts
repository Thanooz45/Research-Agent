export type VerdictStatus = "supported" | "contradicted" | "unverified";
export type RouterIntent = "chat" | "doc_qa" | "summarize" | "compare" | "research" | "verify";

export type Citation = {
  citation_id: string;
  source_kind: "rag" | "mcp" | "web";
  title: string;
  doc_id?: string | null;
  page?: number | null;
  location_label?: string | null;
  chunk_id?: string | null;
  source_url?: string | null;
  quote: string;
  retrieved_at: string;
};

export type ClaimVerdict = {
  claim_id: string;
  claim: string;
  status: VerdictStatus;
  confidence: number;
  rationale: string;
  citations: Citation[];
};

export type VerificationReport = {
  thread_id: string;
  query: string;
  answer_markdown: string;
  intent?: RouterIntent;
  general_knowledge?: boolean;
  citations?: Citation[];
  verdicts: ClaimVerdict[];
  retries_used: number;
  budget_exhausted: boolean;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens: number;
  estimated_cost_usd?: number;
  latency_ms: number;
  message_id?: string;
  user_message_id?: string;
  suggested_questions?: string[];
};

export type Corpus = {
  id: string;
  name: string;
  description?: string | null;
  document_count?: number;
};

export type Document = {
  id: string;
  filename: string;
  mime_type?: string;
  status: string;
  page_count?: number | null;
  token_count?: number;
  error_message?: string | null;
  source_available?: boolean;
};

export type MessageAttachment = {
  id: string;
  filename: string;
  mime_type?: string;
};

export type Message = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  intent?: RouterIntent;
  general_knowledge?: boolean;
  citations?: Citation[];
  verdicts?: ClaimVerdict[];
  suggested_questions?: string[];
  sub_questions?: string[];
  attachments?: MessageAttachment[];
  feedback?: "up" | "down" | null;
};

export type Thread = {
  thread_id: string;
  title: string;
  corpus_id?: string | null;
  pinned?: boolean;
  archived?: boolean;
  updated_at?: string;
};

export type ThreadDetail = Thread & {
  messages?: Message[];
  latest_report?: VerificationReport | null;
  interrupted?: boolean;
  pending_verdicts?: ClaimVerdict[];
  interrupt_reason?: string;
};

export type AttachmentUpload = {
  localId: string;
  file: File;
  filename: string;
  documentId?: string;
  corpusId?: string;
  progress: number;
  status: "uploading" | "processing" | "indexed" | "failed";
  error?: string;
  previewUrl?: string;
};

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  tenant_id: string;
};

export type AppConfig = {
  max_retries: number;
  mcp_configured: boolean;
  web_search_available: boolean;
  provider_keys: string[];
};
