import { useCallback, useState } from "react";
import type { StockKind } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useSavePdf } from "../../hooks/useSavePdf";
import { loadLogoDataUrl, openPrintDocumentAsync, urduFontFaceCss } from "../../platform/print";
import { toIsoDate } from "../../utils/dates";
import { currentColorDictionary } from "../colorTranslation/colorDictionaryStore";
import { buildStockSheet, parseStockSheetReply, type StockSheet } from "./stockSheet";
import { buildStockSheetFailureHtml, buildStockSheetHtml } from "./stockSheetPrint";

// The Dana Stock Sheet, printed or saved as a PDF (2 Dec 2026), both drawn by stockSheetPrint.ts from the same read of
// the whole store: the sheet always shows the balances as they are at that moment, not the page on screen. The print
// window opens inside the click (so it is never taken for a pop-up) and is filled once the store has been read; the
// PDF is written by the main process (savePdfDocument): real text, the Urdu font inside it, A4 portrait.

export const usePrintStockSheet = (kind: StockKind) => {
  const api = useDesktopApi();
  const [blocked, setBlocked] = useState(false);
  const pdf = useSavePdf(copy.stockPdf);

  /** The whole store, grouped; throws the reason when it could not be read. */
  const readSheet = useCallback(async (): Promise<StockSheet> => {
    const parsed = parseStockSheetReply(await api.listKindStockSheet(kind));
    if (!parsed.ok) throw new Error(parsed.reason);
    return buildStockSheet(parsed.rows, kind);
  }, [api, kind]);

  /** The sheet as a page, with the company logo (read once per sheet, embedded so the PDF carries it). */
  const sheetHtml = useCallback(
    async (sheet: StockSheet, takenAt: Date, printButton: boolean) =>
      buildStockSheetHtml({ sheet, colours: currentColorDictionary(), takenAt, logoDataUrl: await loadLogoDataUrl(), urduFontCss: urduFontFaceCss(), printButton }),
    []
  );

  const readPrintHtml = useCallback(async (): Promise<string> => {
    try {
      return await sheetHtml(await readSheet(), new Date(), true);
    } catch (failure) {
      return buildStockSheetFailureHtml(failure instanceof Error ? failure.message : copy.kindStock.unreadable);
    }
  }, [readSheet, sheetHtml]);

  const print = useCallback(() => setBlocked(!openPrintDocumentAsync(readPrintHtml())), [readPrintHtml]);

  const exportPdf = useCallback(
    () =>
      void pdf.save("sheet", async () => {
        const takenAt = new Date();
        return { html: await sheetHtml(await readSheet(), takenAt, false), fileName: copy.kindStock.sheetFileName(toIsoDate(takenAt)), pageNumbers: true };
      }),
    [pdf, readSheet, sheetHtml]
  );

  return { print, exportPdf, exporting: pdf.making !== null, blockedMessage: blocked ? copy.kindStock.printBlocked : null };
};
