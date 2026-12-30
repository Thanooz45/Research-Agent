import { useCallback, useEffect, useRef, useState } from "react";
import { api, uploadDocument } from "../lib/api";
import type { AttachmentUpload } from "../types/contracts";

export function useFileAttachments(onCorpusResolved?: (corpusId: string) => void) {
  const [attachments, setAttachments] = useState<AttachmentUpload[]>([]);
  const timers = useRef<Record<string, number>>({});

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      Object.values(activeTimers).forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const updateItem = useCallback((localId: string, patch: Partial<AttachmentUpload>) => {
    setAttachments((current) =>
      current.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
    );
  }, []);

  const pollStatus = useCallback(
    (localId: string, documentId: string) => {
      const check = async () => {
        try {
          const doc = await api<{ status: string; error_message?: string | null; corpus_id?: string }>(
            `/api/v1/docs/${documentId}`,
          );
          if (doc.status === "indexed") {
            updateItem(localId, { status: "indexed", progress: 100 });
            delete timers.current[localId];
            return;
          }
          if (doc.status === "failed") {
            updateItem(localId, {
              status: "failed",
              error: doc.error_message || "File indexing failed.",
            });
            delete timers.current[localId];
            return;
          }
          timers.current[localId] = window.setTimeout(() => void check(), 750);
        } catch {
          timers.current[localId] = window.setTimeout(() => void check(), 1200);
        }
      };
      timers.current[localId] = window.setTimeout(() => void check(), 500);
    },
    [updateItem],
  );

  const uploadSingle = useCallback(
    async (entry: AttachmentUpload, opts: { corpusId?: string; threadId?: string }) => {
      updateItem(entry.localId, { status: "uploading", progress: 0, error: undefined });
      try {
        const res = await uploadDocument(entry.file, opts, (percent) => {
          updateItem(entry.localId, { progress: percent });
        });
        if (res.corpus_id && onCorpusResolved) {
          onCorpusResolved(res.corpus_id);
        }
        if (res.status === "indexed") {
          updateItem(entry.localId, {
            documentId: res.document_id,
            corpusId: res.corpus_id,
            status: "indexed",
            progress: 100,
          });
        } else {
          updateItem(entry.localId, {
            documentId: res.document_id,
            corpusId: res.corpus_id,
            status: "processing",
            progress: 100,
          });
          pollStatus(entry.localId, res.document_id);
        }
      } catch (cause) {
        updateItem(entry.localId, {
          status: "failed",
          error: cause instanceof Error ? cause.message : "Upload failed",
        });
      }
    },
    [onCorpusResolved, pollStatus, updateItem],
  );

  const addFiles = useCallback(
    (files: FileList | File[], opts: { corpusId?: string; threadId?: string }) => {
      const list = Array.from(files);
      const created: AttachmentUpload[] = list.map((file) => ({
        localId: crypto.randomUUID(),
        file,
        filename: file.name,
        progress: 0,
        status: "uploading",
        previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      }));
      setAttachments((current) => [...current, ...created]);
      created.forEach((entry) => {
        void uploadSingle(entry, opts);
      });
    },
    [uploadSingle],
  );

  const retryAttachment = useCallback(
    (localId: string, opts: { corpusId?: string; threadId?: string }) => {
      const target = attachments.find((item) => item.localId === localId);
      if (!target) return;
      if (target.documentId) {
        updateItem(localId, { status: "processing", error: undefined });
        api<{ status: string }>(`/api/v1/docs/${target.documentId}/reindex`, { method: "POST" })
          .then((res) => {
            if (res.status === "indexed") {
              updateItem(localId, { status: "indexed" });
            } else {
              pollStatus(localId, target.documentId!);
            }
          })
          .catch((cause) => {
            updateItem(localId, {
              status: "failed",
              error: cause instanceof Error ? cause.message : "Retry failed",
            });
          });
        return;
      }
      void uploadSingle(target, opts);
    },
    [attachments, pollStatus, updateItem, uploadSingle],
  );

  const removeAttachment = useCallback(async (localId: string) => {
    if (timers.current[localId]) {
      window.clearTimeout(timers.current[localId]);
      delete timers.current[localId];
    }
    const target = attachments.find((item) => item.localId === localId);
    setAttachments((current) => current.filter((item) => item.localId !== localId));
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    if (target?.documentId) {
      try {
        await api(`/api/v1/docs/${target.documentId}`, { method: "DELETE" });
      } catch {
        // Ignore if already removed
      }
    }
  }, [attachments]);

  const clearAttachments = useCallback(() => {
    Object.values(timers.current).forEach((t) => window.clearTimeout(t));
    timers.current = {};
    setAttachments((current) => {
      current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
      return [];
    });
  }, []);

  return {
    attachments,
    addFiles,
    retryAttachment,
    removeAttachment,
    clearAttachments,
  };
}
