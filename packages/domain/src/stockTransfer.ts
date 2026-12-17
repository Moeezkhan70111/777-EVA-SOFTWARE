// Stock Transfer: cartons sent between the factory and its showroom (owner, 17 Dec 2026; docs/65 phase 3).
//
// A transfer moves cartons through a third place, TRANSIT, so every carton is somewhere at every moment.
// Each step is a list of ordinary carton movements (carton_stock_events), worked out here and nowhere else:
//
//   send 50            from −50 · TRANSIT +50
//   reverse (an edit)  the send undone: TRANSIT −50 · from +50
//   cancel             the same, as its own step, so every computer knows it was a cancel
//   receive 47 of 50   TRANSIT −47 · to +47              (3 stay in transit: Short by 3)
//   receive 52 of 50   TRANSIT −50 · to +50 · to +2 extra (Extra 2, the owner checks it)
//   settle a short     received late: TRANSIT −3 · to +3
//                      back to sender: TRANSIT −3 · from +3
//                      written off:   TRANSIT −3
//
// The total of all places changes only by an extra (up) or a write-off (down), each named on its transfer.
//
// THE MOVEMENTS ARE THE RECORD of what happened after sending: what was received, by whom and when, and how a
// short was settled are read from them (receivedFrom, settlementFrom), never kept a second time. Only the
// sender's document travels besides: its lines, its revision and whether it was cancelled.
//
// EACH STEP HAS ONE WRITER (writerSite), and the cloud keeps each transfer's steps in order (transferOrderProblem,
// the same rule as cloud 064): a receipt of a revision that was since edited or cancelled is refused, and so is
// an edit or cancel once a receipt reached the cloud. Whichever step reaches the cloud first stands.

import { SITE, SITE_STOCK_LOCATION_TYPE, TRANSIT_LOCATION_TYPE, type Site } from "./sites.js";
import { LEASE_DOMAIN, type LeaseDomain } from "./leases.js";
import { PERMISSION, type PermissionCode } from "./constants.js";

/** The third place a transfer's cartons sit in between sending and receiving. */
export { TRANSIT_LOCATION_TYPE } from "./sites.js";

export const STOCK_TRANSFER_DIRECTION = {
  TO_SHOWROOM: "TO_SHOWROOM",
  TO_FACTORY: "TO_FACTORY",
} as const;
export type StockTransferDirection = (typeof STOCK_TRANSFER_DIRECTION)[keyof typeof STOCK_TRANSFER_DIRECTION];

export const STOCK_TRANSFER_STATUS = {
  /** Sent and not yet received: the sender may still edit or cancel it. */
  SENT: "SENT",
  RECEIVED: "RECEIVED",
  CANCELLED: "CANCELLED",
} as const;
export type StockTransferStatus = (typeof STOCK_TRANSFER_STATUS)[keyof typeof STOCK_TRANSFER_STATUS];

/** What the owner decided about a line's short cartons. */
export const TRANSFER_SETTLEMENT = {
  RECEIVED_LATE: "RECEIVED_LATE",
  BACK_TO_SENDER: "BACK_TO_SENDER",
  WRITTEN_OFF: "WRITTEN_OFF",
} as const;

/** The sender's document: sent (and perhaps received since), or cancelled. Received is read from the movements. */
export const STOCK_TRANSFER_DOCUMENT_STATUS = {
  SENT: "SENT",
  CANCELLED: "CANCELLED",
} as const;
export type TransferSettlement = (typeof TRANSFER_SETTLEMENT)[keyof typeof TRANSFER_SETTLEMENT];

/** Which step of a transfer a movement belongs to, as stored on it. */
export const TRANSFER_STEP = {
  SEND: "SEND",
  REVERSE: "REVERSE",
  CANCEL: "CANCEL",
  RECEIVE: "RECEIVE",
  EXTRA: "EXTRA",
  SETTLE: "SETTLE",
} as const;
export type TransferStep = (typeof TRANSFER_STEP)[keyof typeof TRANSFER_STEP];

export const STOCK_TRANSFER_MAX_LINES = 200;
export const STOCK_TRANSFER_MAX_CARTONS = 100_000;

const DIRECTIONS: ReadonlySet<string> = new Set(Object.values(STOCK_TRANSFER_DIRECTION));
const SETTLEMENTS: ReadonlySet<string> = new Set(Object.values(TRANSFER_SETTLEMENT));

export const isStockTransferDirection = (value: unknown): value is StockTransferDirection => typeof value === "string" && DIRECTIONS.has(value);
export const isTransferSettlement = (value: unknown): value is TransferSettlement => typeof value === "string" && SETTLEMENTS.has(value);

export const formatStockTransferCode = (transferNumber: number): string => `ST-${String(transferNumber).padStart(6, "0")}`;

/** The site that sends and the site that receives. */
export function transferSites(direction: StockTransferDirection): { from: Site; to: Site } {
  return direction === STOCK_TRANSFER_DIRECTION.TO_SHOWROOM
    ? { from: SITE.FACTORY, to: SITE.SHOWROOM }
    : { from: SITE.SHOWROOM, to: SITE.FACTORY };
}

/** Why a line's cartons are not acceptable, or null. Zero is allowed only when receiving. */
export function transferCartonsProblem(cartons: number, allowZero = false): string | null {
  const least = allowZero ? 0 : 1;
  if (!Number.isInteger(cartons) || cartons < least) return allowZero ? "Enter whole cartons, zero or more." : "Enter whole cartons, above zero.";
  if (cartons > STOCK_TRANSFER_MAX_CARTONS) return `One line may move at most ${STOCK_TRANSFER_MAX_CARTONS.toLocaleString("en-US")} cartons.`;
  return null;
}

/** One movement a step makes: where, by how much, and as which step. */
export interface TransferMove {
  readonly locationType: string;
  readonly delta: number;
  readonly step: TransferStep;
}

const placeOf = (site: Site): string => SITE_STOCK_LOCATION_TYPE[site];

/** Sending a line: out of the sender, into transit. */
export function sendMoves(direction: StockTransferDirection, cartons: number): TransferMove[] {
  const { from } = transferSites(direction);
  return [
    { locationType: placeOf(from), delta: -cartons, step: TRANSFER_STEP.SEND },
    { locationType: TRANSIT_LOCATION_TYPE, delta: cartons, step: TRANSFER_STEP.SEND },
  ];
}

/** Undoing a line's send, for an edit (REVERSE) or a cancel (CANCEL): out of transit, back to the sender. */
export function reverseMoves(
  direction: StockTransferDirection,
  cartons: number,
  step: typeof TRANSFER_STEP.REVERSE | typeof TRANSFER_STEP.CANCEL = TRANSFER_STEP.REVERSE
): TransferMove[] {
  const { from } = transferSites(direction);
  return [
    { locationType: TRANSIT_LOCATION_TYPE, delta: -cartons, step },
    { locationType: placeOf(from), delta: cartons, step },
  ];
}

/** What a line's count at receiving leaves to settle or check. */
export function lineOutcome(sent: number, received: number): { short: number; extra: number } {
  return { short: Math.max(0, sent - received), extra: Math.max(0, received - sent) };
}

/** Receiving a line: what arrived leaves transit for the receiver; anything above what was sent is extra. */
export function receiveMoves(direction: StockTransferDirection, sent: number, received: number): TransferMove[] {
  const { to } = transferSites(direction);
  const arrived = Math.min(sent, received);
  const { extra } = lineOutcome(sent, received);
  const moves: TransferMove[] = [];
  if (arrived > 0) {
    moves.push({ locationType: TRANSIT_LOCATION_TYPE, delta: -arrived, step: TRANSFER_STEP.RECEIVE });
    moves.push({ locationType: placeOf(to), delta: arrived, step: TRANSFER_STEP.RECEIVE });
  }
  if (extra > 0) moves.push({ locationType: placeOf(to), delta: extra, step: TRANSFER_STEP.EXTRA });
  return moves;
}

/** Settling a line's short cartons as the owner decided. */
export function settleMoves(direction: StockTransferDirection, short: number, settlement: TransferSettlement): TransferMove[] {
  if (short <= 0) return [];
  const { from, to } = transferSites(direction);
  const leave: TransferMove = { locationType: TRANSIT_LOCATION_TYPE, delta: -short, step: TRANSFER_STEP.SETTLE };
  if (settlement === TRANSFER_SETTLEMENT.WRITTEN_OFF) return [leave];
  const place = settlement === TRANSFER_SETTLEMENT.RECEIVED_LATE ? placeOf(to) : placeOf(from);
  return [leave, { locationType: place, delta: short, step: TRANSFER_STEP.SETTLE }];
}

const STEPS: ReadonlySet<string> = new Set(Object.values(TRANSFER_STEP));
export const isTransferStep = (value: unknown): value is TransferStep => typeof value === "string" && STEPS.has(value);

/**
 * The one site that may write a step: the sender sends, edits and cancels, the receiver receives, and the factory
 * settles a short whichever way the transfer went (the owner settles them on factory computers).
 */
export function writerSite(direction: StockTransferDirection, step: TransferStep): Site {
  const { from, to } = transferSites(direction);
  if (step === TRANSFER_STEP.RECEIVE || step === TRANSFER_STEP.EXTRA) return to;
  if (step === TRANSFER_STEP.SETTLE) return SITE.FACTORY;
  return from;
}

/** How a short was settled, read from its SETTLE movement into a place (none: written off). */
export function settlementFrom(direction: StockTransferDirection, settledInto: string | null): TransferSettlement {
  if (settledInto === null) return TRANSFER_SETTLEMENT.WRITTEN_OFF;
  const { to } = transferSites(direction);
  return settledInto === placeOf(to) ? TRANSFER_SETTLEMENT.RECEIVED_LATE : TRANSFER_SETTLEMENT.BACK_TO_SENDER;
}

/** Where a transfer stands in its order of steps, as the cloud keeps it (064). */
export interface TransferOrderState {
  readonly revision: number;
  /** SENT: open. REVERSED: an edit has begun putting the revision back. RECEIVED, CANCELLED: final. */
  readonly status: "SENT" | "REVERSED" | "RECEIVED" | "CANCELLED";
}

/** Why a step of a revision may not follow the state, or null with the state after it. The cloud's rule, in words. */
export function transferOrderProblem(
  state: TransferOrderState | null,
  step: TransferStep,
  revision: number
): { problem: string } | { problem: null; next: TransferOrderState } {
  const stale = { problem: "STALE_REVISION" } as const;
  if (state === null) return step === TRANSFER_STEP.SEND ? { problem: null, next: { revision, status: "SENT" } } : { problem: "UNKNOWN_TRANSFER" };
  if (revision < state.revision) return stale;
  if (step === TRANSFER_STEP.SEND) {
    if (state.status === "RECEIVED" || state.status === "CANCELLED") return { problem: "TRANSFER_CLOSED" };
    if (revision === state.revision && state.status !== "SENT") return stale;
    if (revision > state.revision && state.status !== "REVERSED") return stale;
    return { problem: null, next: { revision, status: "SENT" } };
  }
  if (revision !== state.revision) return stale;
  return sameRevisionStep(state, step);
}

function sameRevisionStep(state: TransferOrderState, step: TransferStep): { problem: string } | { problem: null; next: TransferOrderState } {
  const allowed: Record<TransferStep, ReadonlyArray<TransferOrderState["status"]>> = {
    SEND: [],
    REVERSE: ["SENT", "REVERSED"],
    CANCEL: ["SENT", "CANCELLED"],
    RECEIVE: ["SENT", "RECEIVED"],
    EXTRA: ["SENT", "RECEIVED"],
    SETTLE: ["RECEIVED"],
  };
  if (!allowed[step].includes(state.status)) return { problem: state.status === "RECEIVED" ? "ALREADY_RECEIVED" : "TRANSFER_CLOSED" };
  const after: Record<TransferStep, TransferOrderState["status"]> = {
    SEND: "SENT", REVERSE: "REVERSED", CANCEL: "CANCELLED", RECEIVE: "RECEIVED", EXTRA: "RECEIVED", SETTLE: "RECEIVED",
  };
  return { problem: null, next: { revision: state.revision, status: after[step] } };
}

/** The lease a step is written under: its one writer's (writerSite) -- the factory's carton lease or the showroom's own. */
export function transferStepLease(direction: StockTransferDirection, step: TransferStep): LeaseDomain {
  return writerSite(direction, step) === SITE.SHOWROOM ? LEASE_DOMAIN.SHOWROOM_STOCK : LEASE_DOMAIN.CARTON_STOCK;
}

/** Who may open Stock Transfer: an administrator, or a person given the Showroom permission (docs/65 phase 4). */
export const STOCK_TRANSFER_ACCESS: readonly PermissionCode[] = [PERMISSION.CARTON_STOCK_ADMIN, PERMISSION.SHOWROOM];

/** The permission a step needs, by its writer: the showroom's steps the Showroom permission, the factory's an administrator. */
export function transferStepPermission(direction: StockTransferDirection, step: TransferStep): PermissionCode {
  return writerSite(direction, step) === SITE.SHOWROOM ? PERMISSION.SHOWROOM : PERMISSION.CARTON_STOCK_ADMIN;
}
