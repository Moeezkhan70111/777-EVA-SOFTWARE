import { useCallback, useEffect, useRef, useState } from "react";
import { DATA_KIND } from "../../../shared/dataChange";
import { copy } from "../../config/copy";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { PagedResult, PendingSupplierBill, PurchaseVoucherListRow } from "../../types/desktopApi";
import { pendingBillsOf } from "./supplierBillReplies";

// THE PENDING SUPPLIER BILLS page's data: the deliveries waiting for a bill, and a page of the bills made. Both are
// read again when a delivery arrives from the store's computer or a bill is saved or deleted anywhere.

export const BILLED_PAGE_SIZE = 25;
const CHANGES = [DATA_KIND.CASH, DATA_KIND.STOCK] as const;
const words = copy.pendingSupplierBills;

export interface Loaded<T> {
  value: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** Runs `read` now, again whenever it changes and on every data change. A newer read always wins over an older one. */
const useRead = <T>(read: () => Promise<T | null>, failed: string): Loaded<T> => {
  const [value, setValue] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const ticket = ++latest.current;
    setLoading(true);
    void Promise.resolve()
      .then(read)
      .then((result) => {
        if (ticket !== latest.current) return;
        if (result === null) setError(failed);
        else { setValue(result); setError(null); }
      })
      .catch(() => { if (ticket === latest.current) setError(failed); })
      .finally(() => { if (ticket === latest.current) setLoading(false); });
  }, [read, failed]);

  useEffect(reload, [reload]);
  useDataChanged(CHANGES, reload);
  return { value, loading, error, reload };
};

export const usePendingSupplierBills = (): Loaded<PendingSupplierBill[]> => {
  const api = useDesktopApi();
  const read = useCallback(async () => pendingBillsOf(await api.listPendingSupplierBills()), [api]);
  return useRead(read, words.failed);
};

const isPage = (reply: unknown): reply is PagedResult<PurchaseVoucherListRow> =>
  typeof reply === "object" && reply !== null && Array.isArray((reply as { rows?: unknown }).rows) && typeof (reply as { total?: unknown }).total === "number";

export const useBilledSupplierBills = (search: string, page: number): Loaded<PagedResult<PurchaseVoucherListRow>> => {
  const api = useDesktopApi();
  const read = useCallback(async () => {
    const reply: unknown = await api.listPurchaseVouchers({ search: search.trim(), page, pageSize: BILLED_PAGE_SIZE });
    return isPage(reply) ? reply : null;
  }, [api, search, page]);
  return useRead(read, words.billedFailed);
};
