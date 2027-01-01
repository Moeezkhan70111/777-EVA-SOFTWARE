import { useCallback, useEffect, useRef, useState } from "react";
import type { StockKind } from "@erp/domain";
import { DATA_KIND } from "../../../shared/dataChange";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useDataChanged } from "../../hooks/useDataChanged";
import { parseStockSheetReply, type StockSheetRow } from "./stockSheet";

// The whole store of one kind, as the Dana Stock Sheet holds it (17 Dec 2026: the page shows the sheet, not a list).
// Read once when the page opens; stock or materials that change underneath reload it QUIETLY (the figures change, the
// search stays). Only the newest answer counts, so a slow early reply cannot overwrite a later one.

const SHEET_CHANGES = [DATA_KIND.STOCK, DATA_KIND.MATERIALS] as const;

export interface StockSheetRead {
  rows: StockSheetRow[] | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export const useStockSheet = (kind: StockKind): StockSheetRead => {
  const api = useDesktopApi();
  const [rows, setRows] = useState<StockSheetRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(
    async (quiet: boolean) => {
      const asked = ++latest.current;
      if (!quiet) setLoading(true);
      try {
        const reply = parseStockSheetReply(await api.listKindStockSheet(kind));
        if (asked !== latest.current) return;
        if (reply.ok) {
          setRows(reply.rows);
          setError(null);
        } else if (!quiet) {
          setError(reply.reason);
        }
      } catch (failure) {
        if (asked === latest.current && !quiet) setError(failure instanceof Error ? failure.message : copy.kindStock.unreadable);
      } finally {
        if (asked === latest.current) setLoading(false);
      }
    },
    [api, kind]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useDataChanged(SHEET_CHANGES, () => void load(true));

  return { rows, loading, error, retry: () => void load(false) };
};
