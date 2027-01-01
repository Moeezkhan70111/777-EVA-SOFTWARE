import React, { useEffect, useState } from "react";
import type { StockKind } from "@erp/domain";
import { PrintPreviewModal, type PrintPreviewPage } from "../../components/shared/PrintPreviewModal";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { A4_PAGE_SIZE, loadLogoDataUrl, urduFontFaceCss } from "../../platform/print";
import { useOptionalNotifications } from "../../state/NotificationsContext";
import { currentColorDictionary } from "../colorTranslation/colorDictionaryStore";
import { KIND_STOCK_TEXT, buildKindSheet } from "./kindStock";
import { parseStockSheetReply } from "./stockSheet";
import { buildStockSheetHtml } from "./stockSheetPrint";

// Print on Dana Stock (owner, 17 Dec 2026: one button, "opens preview first, then print directly, A4"): the shared
// in-app preview showing the Dana Stock Sheet, which goes straight to this computer's printer. The sheet is read again
// when the preview opens, the WHOLE store whatever the page's search, so the paper shows the balances of that moment.
// A store that could not be read is an error in the preview, never a blank or partial sheet.

const text = copy.kindStock;

function useSheetPage(kind: StockKind): PrintPreviewPage {
  const api = useDesktopApi();
  const [page, setPage] = useState<PrintPreviewPage>({ status: "loading" });
  useEffect(() => {
    let current = true;
    const build = async (): Promise<PrintPreviewPage> => {
      const parsed = parseStockSheetReply(await api.listKindStockSheet(kind));
      if (!parsed.ok) return { status: "error", message: parsed.reason };
      const layout = KIND_STOCK_TEXT[kind];
      const sheet = buildKindSheet(parsed.rows, layout);
      const html = buildStockSheetHtml({ sheet, colours: currentColorDictionary(), takenAt: new Date(), logoDataUrl: await loadLogoDataUrl(), urduFontCss: urduFontFaceCss(), layout });
      return { status: "ready", html };
    };
    build()
      .catch((): PrintPreviewPage => ({ status: "error" }))
      .then((next) => { if (current) setPage(next); });
    return () => { current = false; };
  }, [api, kind]);
  return page;
}

export const StockSheetPreview: React.FC<{ kind: StockKind; onClose: () => void }> = ({ kind, onClose }) => {
  const page = useSheetPage(kind);
  const notices = useOptionalNotifications();
  const printed = () => {
    notices?.push("success", text.printedTitle, KIND_STOCK_TEXT[kind].sheetTitle);
    onClose();
  };
  return <PrintPreviewModal page={page} pageSize={A4_PAGE_SIZE} text={text.preview} onPrinted={printed} onClose={onClose} />;
};
