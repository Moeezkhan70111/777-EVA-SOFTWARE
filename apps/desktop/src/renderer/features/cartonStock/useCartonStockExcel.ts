import { useCallback, useState } from "react";
import { CARTON_STOCK_MOST_SHOWN, type StockView } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useOptionalNotifications } from "../../state/NotificationsContext";
import { downloadCsv, exportFileName } from "../../utils/exportFile";
import { parseCartonMatrixReply } from "./cartonMatrixReply";
import { cartonStockCsv } from "./cartonStockExport";
import { cartonShownLines } from "./useCartonStockPdf";

// Carton Stock's Excel download: the same read as its PDF (every article the search, series and view show, not only
// those on screen), flattened by cartonStockExport.ts. A read that fails says so; no half file is saved.

export const useCartonStockExcel = () => {
  const api = useDesktopApi();
  const notices = useOptionalNotifications();
  const [making, setMaking] = useState(false);

  const download = useCallback(
    async (search: string, series: string, view: StockView) => {
      setMaking(true);
      try {
        const reply = parseCartonMatrixReply(await api.getCartonStockMatrix({ search: search.trim(), series, shown: CARTON_STOCK_MOST_SHOWN, view }));
        if (!reply.ok) throw new Error(reply.reason);
        const takenAt = new Date();
        downloadCsv(exportFileName("carton-stock", takenAt), cartonStockCsv(reply.data, cartonShownLines(search, series, view), takenAt));
        notices?.push("success", copy.stockExport.done, copy.stockPdf.carton.title);
      } catch (failure) {
        notices?.push("error", copy.stockPdf.carton.title, failure instanceof Error ? failure.message : copy.kindStock.unreadable);
      } finally {
        setMaking(false);
      }
    },
    [api, notices]
  );

  return { download, making };
};
