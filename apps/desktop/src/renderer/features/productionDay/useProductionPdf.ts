import { useCallback } from "react";
import type { ProductionDayView } from "@erp/domain";
import { copy } from "../../config/copy";
import { useSavePdf } from "../../hooks/useSavePdf";
import { loadLogoDataUrl } from "../../platform/print";
import { productionReportFileName, productionReportHtml } from "./productionReport";

// "Download PDF" for a day's production, or one machine of it (productionReport.ts), saved through the shared
// useSavePdf.

const text = copy.productionReport;

export { parseSavePdfReply, type SavePdfReply } from "../../hooks/useSavePdf";

/** The download, and which one is being made right now: a machine's name, or "" for the whole day. */
export const useProductionPdf = () => {
  const { save, making } = useSavePdf(text);

  const download = useCallback(
    (day: ProductionDayView, machineName: string | null) =>
      save(machineName ?? "", async () => ({
        html: productionReportHtml({ day, machineName, logoDataUrl: await loadLogoDataUrl(), printedAt: new Date() }),
        fileName: productionReportFileName(day.date, machineName),
      })),
    [save]
  );

  return { download, making };
};

export type ProductionPdf = ReturnType<typeof useProductionPdf>;
