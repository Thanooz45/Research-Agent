const configuredBase = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
const baseUrl = new URL(configuredBase);
if (
  typeof window !== "undefined" &&
  ["localhost", "127.0.0.1"].includes(baseUrl.hostname) &&
  !["localhost", "127.0.0.1"].includes(window.location.hostname)
) {
  baseUrl.hostname = window.location.hostname;
}
const base = baseUrl.origin;

const TOKEN_STORAGE_KEY = "verifylens-token";

export function getStoredToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function authHeaders(): Record<string, string> {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...authHeaders(),
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    let message = body || response.statusText;
    try {
      const parsed = JSON.parse(body) as { detail?: unknown };
      if (typeof parsed.detail === "string") message = parsed.detail;
    } catch {
      // Keep raw response message
    }
    throw new ApiError(message, response.status);
  }
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

export function uploadDocument(
  file: File,
  options: { corpusId?: string; threadId?: string },
  onProgress: (percent: number) => void,
): Promise<{
  document_id: string;
  corpus_id: string;
  filename: string;
  mime_type: string;
  status: string;
  pages?: number;
  deduplicated: boolean;
}> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const form = new FormData();
    form.append("file", file);
    if (options.corpusId) form.append("corpus_id", options.corpusId);
    if (options.threadId) form.append("thread_id", options.threadId);

    request.open("POST", `${base}/api/v1/docs`);
    request.withCredentials = true;
    const headers = authHeaders();
    if (headers.Authorization) {
      request.setRequestHeader("Authorization", headers.Authorization);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.onerror = () => reject(new TypeError(`Cannot reach the API at ${base}. Check that the backend is running.`));
    request.onload = () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(request.responseText) as Record<string, unknown>;
      } catch {
        // Ignore non-JSON body
      }
      if (request.status < 200 || request.status >= 300) {
        const detail = typeof body.detail === "string" ? body.detail : request.statusText || "Upload failed";
        reject(new ApiError(detail, request.status));
        return;
      }
      resolve(
        body as {
          document_id: string;
          corpus_id: string;
          filename: string;
          mime_type: string;
          status: string;
          pages?: number;
          deduplicated: boolean;
        },
      );
    };
    request.send(form);
  });
}

export async function downloadExport(payload: {
  title: string;
  content_markdown: string;
  citations: unknown[];
  verdicts: unknown[];
  format: "md" | "pdf";
}): Promise<void> {
  const response = await fetch(`${base}/api/v1/export`, {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new ApiError("Export failed", response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const ext = payload.format === "pdf" ? "pdf" : "md";
  const safeName = (payload.title || "verifylens-report").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase();
  anchor.download = `${safeName}.${ext}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export { base };
