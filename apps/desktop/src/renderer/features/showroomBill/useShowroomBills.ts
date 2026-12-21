import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useRequestId } from "../../hooks/useRequestId";
import { DATA_KIND } from "../../../shared/dataChange";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import type { GatepassStockRow, ShowroomBillEdit, ShowroomBillToSave, ShowroomPaymentDraft } from "../../types/desktopApi";
import { buildStockGrid } from "../../utils/gatepassGrid";
import { useNotifications } from "../../state/NotificationsContext";
import {
  parseBillReply,
  parseClosingReply,
  parseDayReply,
  parseLatestNumber,
  parseMaybeBillReply,
  type Checked,
  type ShowroomBill,
  type ShowroomDay,
  type ShowroomDayClosing,
} from "./showroomBillReply";

// The showroom's cash bills: what Cash Customer Billing reads and writes (docs/65 phase 4 step 4.2). These decide
// nothing about stock or money: the main process checks the rates and the less, takes the cartons out and works out
// every figure (packages/data showroomBills.ts).

const text = copy.showroomBill;
const STOCK_CHANGES = [DATA_KIND.CARTONS, DATA_KIND.PRODUCTS];
const BILL_REQUEST_KEY = "showroom-bill.pending-request";
const PAYMENT_REQUEST_KEY = "showroom-payment.pending-request";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isStockRow = (row: unknown): row is GatepassStockRow =>
  isRecord(row) && typeof row.productVariantId === "string" && typeof row.article === "string" && typeof row.color === "string"
  && typeof row.size === "string" && Number.isInteger(row.storeQuantity) && Number.isInteger(row.reflectedQuantity);

export interface ShowroomStockState {
  rows: GatepassStockRow[];
  loading: boolean;
  error: string | null;
}

/** What the showroom holds, in the factory gatepass grid's shape, read again when cartons or products change. */
export const useShowroomStock = () => {
  const api = useDesktopApi();
  const [stock, setStock] = useState<ShowroomStockState>({ rows: [], loading: true, error: null });
  const latest = useRef(0);
  const reloadStock = useCallback(async () => {
    const request = ++latest.current;
    setStock((prev) => ({ ...prev, loading: true, error: null }));
    const reply: unknown = await api.listShowroomStock().catch(() => null);
    if (request !== latest.current) return;
    const rows = isRecord(reply) && reply.accepted === true && Array.isArray(reply.rows) ? reply.rows : null;
    if (rows && rows.every(isStockRow)) setStock({ rows, loading: false, error: null });
    else setStock({ rows: [], loading: false, error: isRecord(reply) && typeof reply.reason === "string" ? reply.reason : text.stockFailed });
  }, [api]);
  useEffect(() => void reloadStock(), [reloadStock]);
  useDataChanged(STOCK_CHANGES, () => void reloadStock());
  const grid = useMemo(() => buildStockGrid(stock.rows), [stock.rows]);
  return { stock, grid, reloadStock };
};

/** ‹ › over stored documents by number, as the factory's useGatepassNavigation: null while a new one is written. */
export const useShowroomNavigation = <T extends { id: string }>(
  latestOf: () => Promise<number | null>,
  numberOf: (document: T) => number,
  byNumber: (n: number) => Promise<Checked<T | null>>,
) => {
  const { push } = useNotifications();
  const [viewing, setViewing] = useState<T | null>(null);
  const [latest, setLatest] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void latestOf().then(setLatest), [latestOf]);
  const show = useCallback((document: T) => {
    setViewing(document);
    setLatest((prev) => Math.max(prev ?? 0, numberOf(document)));
  }, [numberOf]);
  const goTo = async (n: number) => {
    if (busy || !Number.isInteger(n) || n < 1) return;
    setBusy(true);
    const found = await byNumber(n).catch(() => ({ ok: false as const, reason: text.noAnswer }));
    setBusy(false);
    if (!found.ok) push("error", copy.toast.loadFailed, found.reason);
    else if (found.value) show(found.value);
    else push("info", copy.toast.notFound, text.numberNotFound(n));
  };
  return { viewing, latest, busy, goTo, show, close: () => setViewing(null) };
};

/** The showroom bills' ‹ ›. */
export const useShowroomBillNavigation = () => {
  const api = useDesktopApi();
  const latestOf = useCallback(async () => parseLatestNumber(await api.listShowroomBills({ page: 1, pageSize: 1 }).catch(() => null)), [api]);
  const numberOf = useCallback((document: ShowroomBill) => document.billNumber, []);
  const byNumber = useCallback(async (n: number) => parseMaybeBillReply(await api.getShowroomBillByNumber(n)), [api]);
  return useShowroomNavigation(latestOf, numberOf, byNumber);
};

export type WriteResult<T> = { ok: true; value: T } | { ok: false; reason: string };

/** A bill as the screen sends it: the main process adds who and where. */
export type BillToSave = Omit<ShowroomBillToSave, "requestId">;

/** Saves once per press: a second press while one is in flight saves nothing, a retry saves the same document. */
const useOnce = (key: string) => {
  const request = useRequestId(key);
  return async <T,>(send: (requestId: string) => Promise<Checked<T>>): Promise<WriteResult<T>> => {
    const requestId = request.start();
    if (requestId === null) return { ok: false, reason: text.saving };
    try {
      const reply = await send(requestId);
      request.settle({ renew: reply.ok });
      return reply;
    } catch (error) {
      const refused = leaseRefusalText(error);
      if (refused) request.settle({ renew: false });
      else request.unanswered();
      return { ok: false, reason: refused ?? text.noAnswer };
    }
  };
};

const unanswered = (error: unknown): { ok: false; reason: string } => ({ ok: false, reason: leaseRefusalText(error) ?? text.noAnswer });

/** Saving and cancelling bills. */
export const useShowroomWrites = () => {
  const api = useDesktopApi();
  const onceBill = useOnce(BILL_REQUEST_KEY);
  const saveBill = (draft: BillToSave) => onceBill(async (requestId) => parseBillReply(await api.saveShowroomBill({ requestId, ...draft })));
  const editBill = async (edit: ShowroomBillEdit): Promise<WriteResult<ShowroomBill>> => {
    try { return parseBillReply(await api.editShowroomBill(edit)); } catch (error) { return unanswered(error); }
  };
  const cancelBill = async (billId: string, reason: string): Promise<WriteResult<ShowroomBill>> => {
    try { return parseBillReply(await api.cancelShowroomBill({ billId, reason })); } catch (error) { return unanswered(error); }
  };
  const getBill = async (billId: string): Promise<WriteResult<ShowroomBill>> => {
    try { return parseBillReply(await api.getShowroomBill(billId)); } catch (error) { return unanswered(error); }
  };
  const oncePayment = useOnce(PAYMENT_REQUEST_KEY);
  const receivePayment = (billId: string, payments: ShowroomPaymentDraft[]) =>
    oncePayment(async (requestId) => parseBillReply(await api.receiveShowroomPayment({ requestId, billId, payments })));
  const reversePayment = async (paymentId: string, reason: string): Promise<WriteResult<ShowroomBill>> => {
    try { return parseBillReply(await api.reverseShowroomPayment({ paymentId, reason })); } catch (error) { return unanswered(error); }
  };
  const reopenDay = async (businessDate: string, reason: string): Promise<WriteResult<ShowroomDay>> => {
    try { return parseDayReply(await api.reopenShowroomDay({ businessDate, reason })); } catch (error) { return unanswered(error); }
  };
  const confirmPayment = async (paymentId: string): Promise<WriteResult<ShowroomBill>> => {
    try { return parseBillReply(await api.confirmShowroomPayment({ paymentId })); } catch (error) { return unanswered(error); }
  };
  const getDay = async (date: string): Promise<WriteResult<ShowroomDay>> => {
    try { return parseDayReply(await api.getShowroomDay(date)); } catch (error) { return unanswered(error); }
  };
  const closeDay = async (input: { businessDate: string; openingCashPaisa: number; countedCashPaisa: number; note: string }): Promise<WriteResult<ShowroomDayClosing>> => {
    try { return parseClosingReply(await api.closeShowroomDay(input)); } catch (error) { return unanswered(error); }
  };
  return { saveBill, editBill, cancelBill, getBill, receivePayment, reversePayment, confirmPayment, getDay, closeDay, reopenDay };
};

export type ShowroomWrites = ReturnType<typeof useShowroomWrites>;
