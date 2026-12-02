import { useCallback, useState } from "react";
import { useDesktopApi } from "./useDesktopApi";
import { useOptionalNotifications } from "../state/NotificationsContext";

// SAVING A PRINT-OUT AS A PDF, for every "Export PDF" button (R1): Daily Production, Carton Stock and Upper Stock. The
// page builds the document; the main process asks where to save it and writes the file (savePdfDocument); this says
// how it went. While one PDF is being made, `making` names it, so its button can show it is busy and the rest wait.

export type SavePdfReply = { kind: "saved"; filePath: string } | { kind: "canceled" } | { kind: "failed"; reason: string | null };

/** The main process's answer, checked (R25). Anything that does not read as one is a failure. */
export function parseSavePdfReply(reply: unknown): SavePdfReply {
  const record = typeof reply === "object" && reply !== null ? (reply as Record<string, unknown>) : {};
  if (record.accepted === true && typeof record.filePath === "string") return { kind: "saved", filePath: record.filePath };
  if (record.canceled === true) return { kind: "canceled" };
  return { kind: "failed", reason: typeof record.reason === "string" && record.reason ? record.reason : null };
}

export interface PdfDocument {
  html: string;
  fileName: string;
  landscape?: boolean;
  pageNumbers?: boolean;
}

export interface SavePdfWords {
  savedTitle: string;
  savedBody: (filePath: string) => string;
  failedTitle: string;
  failedBody: string;
}

/** `save(key, build)`: builds the document (reading what it needs) and saves it; `making` is the key being made. */
export const useSavePdf = (words: SavePdfWords) => {
  const api = useDesktopApi();
  const notices = useOptionalNotifications();
  const [making, setMaking] = useState<string | null>(null);

  const save = useCallback(
    async (key: string, build: () => Promise<PdfDocument>) => {
      setMaking(key);
      try {
        const reply = parseSavePdfReply(await api.savePdfDocument(await build()));
        if (reply.kind === "saved") notices?.push("success", words.savedTitle, words.savedBody(reply.filePath));
        if (reply.kind === "failed") notices?.push("error", words.failedTitle, reply.reason ?? words.failedBody);
      } catch (error) {
        notices?.push("error", words.failedTitle, error instanceof Error && error.message ? error.message : words.failedBody);
      } finally {
        setMaking(null);
      }
    },
    [api, notices, words]
  );

  return { save, making };
};
