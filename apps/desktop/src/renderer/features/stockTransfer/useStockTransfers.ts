import { useCallback, useState } from "react";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useLoaded, type Loaded } from "../../hooks/useLoaded";
import { useRequestId } from "../../hooks/useRequestId";
import { DATA_KIND } from "../../../shared/dataChange";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import type { StockTransferLineDraft } from "../../types/desktopApi";
import { parsePageReply, parseTransferReply, type Checked, type Transfer, type TransferPage } from "./stockTransferReply";
import { TRANSFER_TAB, type TransferTab } from "./stockTransferRules";
import { parseChoicesReply, type AdjustmentChoice } from "../stockAdjustment/stockAdjustmentReply";
import type { StockTransferDirection } from "@erp/domain";

// The Stock Transfer page's reads and writes. The page renders; this decides nothing about stock: every step is checked
// again by the main process under its own lease, and by the cloud after it (docs/65).

const text = copy.stockTransfer;
const PAGE_SIZE = 12;
const SEND_REQUEST_KEY = "stock-transfer.pending-request";
const CARTON_CHANGES = [DATA_KIND.CARTONS] as const;
const EMPTY_PAGE: TransferPage = { transfers: [], total: 0, page: 1, pages: 1 };

const asAnswer = <T,>(checked: Checked<T>) =>
  checked.ok ? { accepted: true, value: checked.value } : { accepted: false, reason: checked.reason, value: null };

/**
 * One article's sizes and colours with what the SENDING place holds of each: the factory's store for a transfer to the
 * showroom, the showroom for a return (docs/65 phase 4). The same shape as Stock Adjustment's read, so the grid is shared.
 */
export const useTransferArticle = (article: string, direction: StockTransferDirection): Loaded<AdjustmentChoice[]> => {
  const api = useDesktopApi();
  const read = useCallback(
    async () => asAnswer(parseChoicesReply(await api.getStockTransferArticle(article, direction))),
    [api, article, direction]
  );
  const loaded = useLoaded(`st-article:${direction}:${article}`, article ? read : null, (answer) => answer.value ?? [], [] as AdjustmentChoice[]);
  useDataChanged([DATA_KIND.CARTONS, DATA_KIND.PRODUCTS], () => void loaded.reload());
  return loaded;
};

/** One tab's page of transfers, read again when cartons change anywhere (a transfer arriving moves cartons too). */
export const useTransferList = (tab: TransferTab): Loaded<TransferPage> & { page: number; setPage: (page: number) => void } => {
  const api = useDesktopApi();
  const [page, setPage] = useState(1);
  const status = tab === TRANSFER_TAB.ALL ? null : tab;
  const read = useCallback(async () => asAnswer(parsePageReply(await api.listStockTransfers({ page, pageSize: PAGE_SIZE, status }))), [api, page, status]);
  const loaded = useLoaded(`st-list:${tab}:${page}`, read, (answer) => answer.value ?? EMPTY_PAGE, EMPTY_PAGE);
  useDataChanged(CARTON_CHANGES, () => void loaded.reload());
  return { ...loaded, page, setPage };
};

/** One transfer, read again when cartons change anywhere. Null id reads nothing. */
export const useTransfer = (transferId: string | null): Loaded<Transfer | null> => {
  const api = useDesktopApi();
  const read = useCallback(async () => asAnswer(parseTransferReply(await api.getStockTransfer(transferId ?? ""))), [api, transferId]);
  const loaded = useLoaded(`st-one:${transferId ?? ""}`, transferId ? read : null, (answer) => answer.value ?? null, null as Transfer | null);
  useDataChanged(CARTON_CHANGES, () => void loaded.reload());
  return loaded;
};

/** A write's answer as the dialogs take it: the transfer, or the reason it was refused (ConfirmDialog stays open). */
export type WriteResult = { ok: true; transfer: Transfer } | { ok: false; reason: string };

const settled = async (call: () => Promise<unknown>): Promise<WriteResult> => {
  try {
    const reply = parseTransferReply(await call());
    return reply.ok ? { ok: true, transfer: reply.value } : { ok: false, reason: reply.reason };
  } catch (error) {
    return { ok: false, reason: leaseRefusalText(error) ?? text.noAnswer };
  }
};

/** Every write the page makes. `onWritten` reloads what shows. */
export const useTransferWrites = (onWritten: () => void) => {
  const api = useDesktopApi();
  const request = useRequestId(SEND_REQUEST_KEY);
  const after = (result: WriteResult): WriteResult => {
    if (result.ok) onWritten();
    return result;
  };

  /** A new transfer, once per press: a second press while one is in flight sends nothing. */
  const send = async (draft: { direction: string; businessDate: string; remarks: string; lines: StockTransferLineDraft[] }): Promise<WriteResult> => {
    const requestId = request.start();
    if (requestId === null) return { ok: false, reason: text.sending };
    try {
      const reply = parseTransferReply(await api.sendStockTransfer({ requestId, ...draft }));
      request.settle({ renew: reply.ok });
      return after(reply.ok ? { ok: true, transfer: reply.value } : { ok: false, reason: reply.reason });
    } catch (error) {
      const refused = leaseRefusalText(error);
      if (refused) request.settle({ renew: false });
      else request.unanswered();
      return { ok: false, reason: refused ?? text.noAnswer };
    }
  };

  return {
    send,
    edit: async (transfer: Transfer, lines: StockTransferLineDraft[]) =>
      after(await settled(() => api.editStockTransfer({ transferId: transfer.id, revision: transfer.revision, lines }))),
    cancel: async (transfer: Transfer, reason: string) =>
      after(await settled(() => api.cancelStockTransfer({ transferId: transfer.id, revision: transfer.revision, reason }))),
    receive: async (transfer: Transfer, counts: Array<{ lineId: string; cartons: number }>) =>
      after(await settled(() => api.receiveStockTransfer({ transferId: transfer.id, revision: transfer.revision, counts }))),
    settle: async (transfer: Transfer, lineId: string, settlement: string) =>
      after(await settled(() => api.settleStockTransferLine({ transferId: transfer.id, lineId, settlement }))),
  };
};

export type TransferWrites = ReturnType<typeof useTransferWrites>;
