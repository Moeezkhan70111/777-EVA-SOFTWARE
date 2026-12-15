import { useCallback, useState } from "react";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { loadLogoDataUrl } from "../../platform/print";
import { useOptionalNotifications } from "../../state/NotificationsContext";
import { formatDateTime } from "../../utils/dates";
import { downloadCsv } from "../../utils/exportFile";
import { parseSavePdfReply } from "../productionDay/useProductionPdf";
import type { PartySummary } from "./partySummary";
import { partyParchaFileName, partyParchaHtml } from "./partyParchaReport";
import { partyParchaSheet } from "./partySummarySheet";

// "Download PDF" and "Download Excel" for the Party Parcha (its Print is ParchaPrintPreview, inside the app): the PDF through the one PDF writer (savePdfDocument), the
// spreadsheet through the one CSV writer, as the Customer Ledger's downloads do.

const text = copy.partyParcha;

export interface ParchaDownloadInput {
  customerName: string;
  fromDate: string;
  toDate: string;
  summary: PartySummary;
}

export function usePartyParchaDownloads() {
  const api = useDesktopApi();
  const notices = useOptionalNotifications();
  const [making, setMaking] = useState(false);

  const downloadPdf = useCallback(async (input: ParchaDownloadInput) => {
    setMaking(true);
    try {
      const html = partyParchaHtml({ ...input, logoDataUrl: await loadLogoDataUrl(), printedAt: formatDateTime(new Date()) });
      const fileName = `${partyParchaFileName(input.customerName, input.fromDate, input.toDate)}.pdf`;
      const reply = parseSavePdfReply(await api.savePdfDocument({ html, fileName, landscape: false, pageNumbers: true }));
      if (reply.kind === "saved") notices?.push("success", text.pdfSavedTitle, reply.filePath);
      if (reply.kind === "failed") notices?.push("error", text.pdfFailedTitle, reply.reason ?? text.pdfFailedBody);
    } catch (error) {
      notices?.push("error", text.pdfFailedTitle, error instanceof Error && error.message ? error.message : text.pdfFailedBody);
    } finally {
      setMaking(false);
    }
  }, [api, notices]);

  const downloadExcel = useCallback((input: ParchaDownloadInput) => {
    downloadCsv(partyParchaFileName(input.customerName, input.fromDate, input.toDate), partyParchaSheet({ ...input, printedAt: formatDateTime(new Date()) }));
  }, []);

  return { downloadPdf, downloadExcel, making };
}
