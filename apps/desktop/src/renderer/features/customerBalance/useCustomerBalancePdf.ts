import { useCallback } from "react";
import { copy } from "../../config/copy";
import { useSavePdf } from "../../hooks/useSavePdf";
import { loadLogoDataUrl } from "../../platform/print";
import { customerBalanceFileName, customerBalanceReportHtml, type CustomerBalanceReportInput } from "./customerBalanceReport";

// Saves the Customer Balance page as a PDF: every customer the group and search show, with the same totals as on screen.

type PdfRequest = Omit<CustomerBalanceReportInput, "logoDataUrl" | "printedAt">;

export const useCustomerBalancePdf = () => {
  const { save, making } = useSavePdf(copy.stockPdf);

  const download = useCallback(
    (request: PdfRequest) =>
      save("customer-balance", async () => {
        const printedAt = new Date();
        const html = customerBalanceReportHtml({ ...request, logoDataUrl: await loadLogoDataUrl(), printedAt });
        return { html, fileName: customerBalanceFileName(printedAt), pageNumbers: true };
      }),
    [save]
  );

  return { download, making: making !== null };
};
