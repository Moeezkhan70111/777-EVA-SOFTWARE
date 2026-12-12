import { useCallback, useEffect, useRef, useState } from "react";
import { DATA_KIND } from "../../../shared/dataChange";
import { copy } from "../../config/copy";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { ClaimVoucherList, ClaimVoucherListRow } from "../../types/desktopApi";

// THE CLAIM VOUCHERS LIST's data (owner, 9 Dec 2026: "add claim vouchers page to see all the vouchers"): a page of live
// claims from the main process, searched there, read again when a claim is saved, edited or cancelled anywhere. The
// reply is checked before it is used (R25): one malformed row fails the read, so a list with claims missing is never shown.

export const CLAIM_LIST_PAGE_SIZE = 25;
const CASH_CHANGES = [DATA_KIND.CASH] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

const rowOf = (value: unknown): ClaimVoucherListRow | null => {
  if (!isRecord(value)) return null;
  const { id, voucherNumber, voucherDate, remarks, customers, lineCount, totalPaisa } = value;
  if (typeof id !== "string" || !isCount(voucherNumber) || typeof voucherDate !== "string" || typeof remarks !== "string") return null;
  if (!Array.isArray(customers) || !customers.every((name) => typeof name === "string") || !isCount(lineCount) || !isCount(totalPaisa)) return null;
  return { id, voucherNumber, voucherDate, remarks, customers: customers as string[], lineCount, totalPaisa };
};

/** The list in a reply, or the reason it could not be read. */
export function claimListOf(reply: unknown): { ok: true; list: ClaimVoucherList } | { ok: false; reason: string } {
  const failed = { ok: false as const, reason: copy.claimVoucherList.failed };
  if (!isRecord(reply)) return failed;
  if (reply.accepted !== true) return { ok: false, reason: typeof reply.reason === "string" && reply.reason ? reply.reason : failed.reason };
  const value = reply.value;
  if (!isRecord(value) || !Array.isArray(value.rows) || !isCount(value.total) || !isCount(value.totalPaisa) || !isCount(value.page) || !isCount(value.pageSize)) return failed;
  const rows = value.rows.map(rowOf);
  if (!rows.every((row): row is ClaimVoucherListRow => row !== null)) return failed;
  return { ok: true, list: { rows, total: value.total, totalPaisa: value.totalPaisa, page: value.page, pageSize: value.pageSize } };
}

export interface ClaimListState {
  list: ClaimVoucherList | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** The claims matching `search`, on `page`. A newer read always wins over an older one still on its way. */
export const useClaimVoucherList = (search: string, page: number): ClaimListState => {
  const api = useDesktopApi();
  const [list, setList] = useState<ClaimVoucherList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const ticket = ++latest.current;
    setLoading(true);
    void Promise.resolve()
      .then(() => api.listClaimVouchers({ search: search.trim(), page, pageSize: CLAIM_LIST_PAGE_SIZE }))
      .then((reply) => {
        if (ticket !== latest.current) return;
        const read = claimListOf(reply);
        if (read.ok) { setList(read.list); setError(null); } else setError(read.reason);
      })
      .catch(() => { if (ticket === latest.current) setError(copy.claimVoucherList.failed); })
      .finally(() => { if (ticket === latest.current) setLoading(false); });
  }, [api, search, page]);

  useEffect(reload, [reload]);
  useDataChanged(CASH_CHANGES, reload);
  return { list, loading, error, reload };
};
