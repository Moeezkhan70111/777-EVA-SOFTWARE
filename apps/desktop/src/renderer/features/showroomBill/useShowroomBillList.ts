import { useCallback, useEffect, useRef, useState } from "react";
import type { ShowroomSaleKind } from "@erp/domain";
import { DATA_KIND } from "../../../shared/dataChange";
import { copy } from "../../config/copy";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { parseBillList, type ShowroomBillList } from "./showroomBillReply";

// CASH BILLS' data (owner, 17 Dec 2026: "a history page where we can see all the cash bills made"): a page of the
// showroom's bills from the main process, searched and filtered by date there, with the saved ones summed there too.
// Read again when cartons change anywhere (a bill saved, edited or cancelled moves or prices them). Checked (R25).

export const CASH_BILL_LIST_PAGE_SIZE = 25;
const BILL_CHANGES = [DATA_KIND.CARTONS] as const;

export interface CashBillListQuery {
  search: string;
  from: string;
  to: string;
  page: number;
  /** Only saved bills that still owe money. */
  due: boolean;
  /** Only bills with online money waiting to be confirmed. */
  unconfirmed: boolean;
  /** Every sale, the cash sales, or the credit sales. */
  sale: ShowroomSaleKind;
}

export interface CashBillListState {
  list: ShowroomBillList | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** The bills matching the query. A newer read always wins over an older one still on its way. */
export const useShowroomBillList = ({ search, from, to, page, due, unconfirmed, sale }: CashBillListQuery): CashBillListState => {
  const api = useDesktopApi();
  const [list, setList] = useState<ShowroomBillList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const ticket = ++latest.current;
    setLoading(true);
    void Promise.resolve()
      .then(() => api.listShowroomBills({ page, pageSize: CASH_BILL_LIST_PAGE_SIZE, search: search.trim(), from, to, due, unconfirmed, sale }))
      .then((reply) => {
        if (ticket !== latest.current) return;
        const read = parseBillList(reply);
        if (read.ok) { setList(read.value); setError(null); } else setError(read.reason);
      })
      .catch(() => { if (ticket === latest.current) setError(copy.cashBillList.failed); })
      .finally(() => { if (ticket === latest.current) setLoading(false); });
  }, [api, search, from, to, page, due, unconfirmed, sale]);

  useEffect(reload, [reload]);
  useDataChanged(BILL_CHANGES, reload);
  return { list, loading, error, reload };
};
