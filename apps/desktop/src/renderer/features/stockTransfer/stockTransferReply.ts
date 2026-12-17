import {
  isStockTransferDirection,
  isTransferSettlement,
  STOCK_TRANSFER_STATUS,
  type StockTransferDirection,
  type StockTransferStatus,
  type TransferSettlement,
} from "@erp/domain";
import { copy } from "../../config/copy";

// What the Stock Transfer page reads from the main process, checked at the boundary (R25). Every figure is the main
// process's (packages/data stockTransfers.ts): what arrived, the short and the extra are worked out there, from the
// transfer's movements. Anything malformed is a failure, never a blank list.

export interface TransferLine {
  readonly id: string;
  readonly lineNo: number;
  /** The product the colour is of: what an edit sends the line back as. */
  readonly articleSizeId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartonsSent: number;
  /** Null until the transfer is received. */
  readonly cartonsReceived: number | null;
  readonly short: number;
  readonly extra: number;
  readonly settlement: TransferSettlement | null;
}

export interface Transfer {
  readonly id: string;
  readonly code: string;
  readonly direction: StockTransferDirection;
  readonly status: StockTransferStatus;
  readonly revision: number;
  readonly businessDate: string;
  readonly remarks: string | null;
  readonly sentBy: string;
  readonly sentAt: string;
  readonly editedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly receivedBy: string | null;
  readonly receivedAt: string | null;
  readonly cartonsSent: number;
  readonly shortOpen: number;
  readonly extra: number;
  readonly lines: readonly TransferLine[];
}

export interface TransferPage {
  readonly transfers: readonly Transfer[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);
const STATUSES: ReadonlySet<unknown> = new Set(Object.values(STOCK_TRANSFER_STATUS));

const failed = (reply: unknown): { ok: false; reason: string } => ({
  ok: false,
  reason: isRecord(reply) && isText(reply.reason) ? reply.reason : copy.stockTransfer.failed,
});

function readLine(value: unknown): TransferLine | null {
  if (!isRecord(value)) return null;
  const { id, lineNo, articleSizeId, article, size, color, cartonsSent, cartonsReceived, short, extra, settlement } = value;
  if (!isText(id) || !isCount(lineNo) || !isText(articleSizeId) || !isText(article) || !isText(size) || !isText(color) || !isCount(cartonsSent)) return null;
  if (!(cartonsReceived === null || isCount(cartonsReceived)) || !isCount(short) || !isCount(extra)) return null;
  if (!(settlement === null || isTransferSettlement(settlement))) return null;
  return { id, lineNo, articleSizeId, article, size, color, cartonsSent, cartonsReceived, short, extra, settlement };
}

const isStatus = (value: unknown): value is StockTransferStatus => STATUSES.has(value);

/** Who and when, past sending: each absent until it happened. */
function readHistory(v: Record<string, unknown>): Pick<Transfer, "remarks" | "editedAt" | "cancelledAt" | "cancelReason" | "receivedBy" | "receivedAt"> | null {
  const { remarks, editedAt, cancelledAt, cancelReason, receivedBy, receivedAt } = v;
  if (!isTextOrNull(remarks) || !isTextOrNull(editedAt) || !isTextOrNull(cancelledAt)) return null;
  if (!isTextOrNull(cancelReason) || !isTextOrNull(receivedBy) || !isTextOrNull(receivedAt)) return null;
  return { remarks, editedAt, cancelledAt, cancelReason, receivedBy, receivedAt };
}

function readTransfer(value: unknown): Transfer | null {
  if (!isRecord(value)) return null;
  const { id, code, direction, status, revision, businessDate, sentBy, sentAt, cartonsSent, shortOpen, extra } = value;
  if (!isText(id) || !isText(code) || !isText(businessDate) || !isText(sentBy) || !isText(sentAt)) return null;
  if (!isStockTransferDirection(direction) || !isStatus(status) || !isCount(revision)) return null;
  if (!isCount(cartonsSent) || !isCount(shortOpen) || !isCount(extra) || !Array.isArray(value.lines)) return null;
  const history = readHistory(value);
  const lines: TransferLine[] = [];
  for (const raw of value.lines) {
    const line = readLine(raw);
    if (line === null) return null;
    lines.push(line);
  }
  if (history === null) return null;
  return { id, code, direction, status, revision, businessDate, sentBy, sentAt, cartonsSent, shortOpen, extra, ...history, lines };
}

/** One transfer, as a write or a read answers it. */
export function parseTransferReply(reply: unknown): Checked<Transfer> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  const transfer = readTransfer(reply.transfer);
  return transfer ? { ok: true, value: transfer } : { ok: false, reason: copy.stockTransfer.unreadable };
}

/** A page of transfers. */
export function parsePageReply(reply: unknown): Checked<TransferPage> {
  if (!isRecord(reply) || reply.accepted !== true || !isRecord(reply.page)) return failed(reply);
  const { transfers, total, page, pages } = reply.page;
  if (!Array.isArray(transfers) || !isCount(total) || !isCount(page) || !isCount(pages)) return { ok: false, reason: copy.stockTransfer.unreadable };
  const read: Transfer[] = [];
  for (const raw of transfers) {
    const transfer = readTransfer(raw);
    if (transfer === null) return { ok: false, reason: copy.stockTransfer.unreadable };
    read.push(transfer);
  }
  return { ok: true, value: { transfers: read, total, page, pages } };
}
