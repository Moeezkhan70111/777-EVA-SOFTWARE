import {
  cartonAdjustmentDozens,
  cartonsToDozens,
  STOCK_TRANSFER_STATUS,
  TRANSFER_STEP,
  transferStepLease,
  type LeaseDomain,
  type TransferStep,
} from "@erp/domain";
import type { Transfer, TransferLine } from "./stockTransferReply";

// WHAT THE PAGE MAY OFFER, AND HOW IT READS TYPED DOZENS. Plain functions, so the page only renders (R13). They decide
// nothing about stock: the main process checks every step again, under its own lease, and the cloud again after it.
//
// A step is offered only where it can be written (@erp/domain transferStepLease): the sender edits and cancels, the
// receiver receives, the factory settles a short.

/** The tabs of the list: every transfer, or one status. */
export const TRANSFER_TAB = {
  ALL: "ALL",
  SENT: STOCK_TRANSFER_STATUS.SENT,
  RECEIVED: STOCK_TRANSFER_STATUS.RECEIVED,
  CANCELLED: STOCK_TRANSFER_STATUS.CANCELLED,
} as const;
export type TransferTab = (typeof TRANSFER_TAB)[keyof typeof TRANSFER_TAB];
export const TRANSFER_TABS: readonly TransferTab[] = Object.values(TRANSFER_TAB);

/** Whether this computer may write a lease now (useWriteLease's answer). */
export type MayWrite = (domain: LeaseDomain) => boolean;

export interface TransferActions {
  readonly edit: boolean;
  readonly cancel: boolean;
  readonly receive: boolean;
  /** Settling a short line: offered per line by canSettle. */
  readonly settle: boolean;
}

const may = (transfer: Transfer, step: TransferStep, mayWrite: MayWrite): boolean => mayWrite(transferStepLease(transfer.direction, step));

export function transferActions(transfer: Transfer, mayWrite: MayWrite): TransferActions {
  const open = transfer.status === STOCK_TRANSFER_STATUS.SENT;
  return {
    edit: open && may(transfer, TRANSFER_STEP.REVERSE, mayWrite),
    cancel: open && may(transfer, TRANSFER_STEP.CANCEL, mayWrite),
    receive: open && may(transfer, TRANSFER_STEP.RECEIVE, mayWrite),
    settle: transfer.status === STOCK_TRANSFER_STATUS.RECEIVED && transfer.shortOpen > 0 && may(transfer, TRANSFER_STEP.SETTLE, mayWrite),
  };
}

/** A line whose short still waits for the owner's decision. */
export const canSettle = (line: TransferLine): boolean => line.short > 0 && line.settlement === null;

/** Cartons as the screen shows them: dozens, a half as .5. */
export const dozensText = (cartons: number): string => String(cartonsToDozens(cartons));

export type TypedCartons = { ok: true; cartons: number } | { ok: false; reason: string };

/** Typed dozens as whole cartons. A count may be 0 (nothing of that line came); a line sent may not. */
export function typedCartons(typed: string, allowZero: boolean): TypedCartons {
  const raw = typed.trim().replace(/,/g, "");
  if (allowZero && raw !== "" && Number(raw) === 0) return { ok: true, cartons: 0 };
  const read = cartonAdjustmentDozens(raw);
  return read.ok ? { ok: true, cartons: read.cartons } : read;
}

/** The counts a receipt starts from: every line as sent, so only what differs is typed (Default Effect). */
export const countsAsSent = (transfer: Transfer): Record<string, string> =>
  Object.fromEntries(transfer.lines.map((line) => [line.id, dozensText(line.cartonsSent)]));

export interface ReceiptCheck {
  readonly counts: ReadonlyArray<{ lineId: string; cartons: number }>;
  readonly problems: ReadonlyMap<string, string>;
  /** Cartons short and extra, over every line, as counted. */
  readonly short: number;
  readonly extra: number;
  /** Every line counted 0: refused by the main process too, so the sender cancels instead. */
  readonly nothing: boolean;
}

/** The typed counts, read: each line's cartons or its problem, and what they add up to against what was sent. */
export function checkReceipt(transfer: Transfer, typed: Readonly<Record<string, string>>): ReceiptCheck {
  const counts: Array<{ lineId: string; cartons: number }> = [];
  const problems = new Map<string, string>();
  let short = 0;
  let extra = 0;
  for (const line of transfer.lines) {
    const read = typedCartons(typed[line.id] ?? "", true);
    if (!read.ok) {
      problems.set(line.id, read.reason);
      continue;
    }
    counts.push({ lineId: line.id, cartons: read.cartons });
    short += Math.max(0, line.cartonsSent - read.cartons);
    extra += Math.max(0, read.cartons - line.cartonsSent);
  }
  const nothing = problems.size === 0 && counts.every((count) => count.cartons === 0);
  return { counts, problems, short, extra, nothing };
}
