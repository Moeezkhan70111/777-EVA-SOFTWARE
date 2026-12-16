// Stock Transfer: cartons sent between the factory and its showroom (owner, 17 Dec 2026; docs/65 phase 3).
//
// A transfer moves cartons through a third place, TRANSIT, so every carton is somewhere at every moment.
// Each step is a list of ordinary carton movements (carton_stock_events), worked out here and nowhere else:
//
//   send 50            from −50 · TRANSIT +50
//   reverse (edit, cancel) the send undone: TRANSIT −50 · from +50
//   receive 47 of 50   TRANSIT −47 · to +47              (3 stay in transit: Short by 3)
//   receive 52 of 50   TRANSIT −50 · to +50 · to +2 extra (Extra 2, the owner checks it)
//   settle a short     received late: TRANSIT −3 · to +3
//                      back to sender: TRANSIT −3 · from +3
//                      written off:   TRANSIT −3
//
// The total of all places changes only by an extra (up) or a write-off (down), each named on its transfer.

import { SITE, SITE_STOCK_LOCATION_TYPE, type Site } from "./sites.js";

/** The third place a transfer's cartons sit in between sending and receiving. */
export const TRANSIT_LOCATION_TYPE = "TRANSIT";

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
export type TransferSettlement = (typeof TRANSFER_SETTLEMENT)[keyof typeof TRANSFER_SETTLEMENT];

/** Which step of a transfer a movement belongs to, as stored on it. */
export const TRANSFER_STEP = {
  SEND: "SEND",
  REVERSE: "REVERSE",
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

/** Undoing a line's send, for an edit or a cancel: out of transit, back to the sender. */
export function reverseMoves(direction: StockTransferDirection, cartons: number): TransferMove[] {
  const { from } = transferSites(direction);
  return [
    { locationType: TRANSIT_LOCATION_TYPE, delta: -cartons, step: TRANSFER_STEP.REVERSE },
    { locationType: placeOf(from), delta: cartons, step: TRANSFER_STEP.REVERSE },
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
