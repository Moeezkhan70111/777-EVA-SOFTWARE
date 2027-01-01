// Carton stock movements — the ways the carton figure moves (docs/42), a Stock Transfer's and a showroom sale's (docs/65), and B maal's four (local 143).
//
//   MANUAL_PRODUCE          Manual Production stocks cartons              +cartons
//   GATEPASS_ISSUE          a gatepass takes them out when it is made     -cartons
//   GATEPASS_CANCEL         cancelling it puts back exactly what it took  +cartons
//   MANUAL_PRODUCTION_VOID  a voided entry takes its cartons back out     -cartons
//   CARTON_ADJUST_IN        an administrator's correction, with a reason  +cartons
//   CARTON_ADJUST_OUT       an administrator's correction, with a reason  -cartons
//   TRANSFER_OUT            a Stock Transfer takes them out of a place    -cartons
//   TRANSFER_IN             a Stock Transfer puts them into a place       +cartons
//
// A transfer's movements name their place (WAREHOUSE, SHOWROOM, TRANSIT) and their step (stockTransfer.ts);
// every other movement is the store's, WAREHOUSE.
//
// B MAAL (owner, 29 Dec 2026) has a figure of its own per article + size, with no colour. Its movements sit in the
// same table and travel the same way, but never move a colour's figure (moveCartonStock skips them):
//   B_ADJUST_IN             B maal recorded in, with a reason             +cartons
//   B_ADJUST_OUT            B maal taken out to correct the count         -cartons
//   B_BILL_ISSUE            a B bill takes its B maal out                 -cartons
//   B_BILL_RETURN           a B bill gives back what it no longer bills   +cartons
//
// The quantity is always the number of cartons, positive. The type alone decides the sign, and every
// event also carries the result (balance_delta) so a receiving computer applies exactly what the
// origin applied, as raw material does (stockEvents.ts). Every reader and writer uses this rule.

export const CARTON_STOCK_EVENT_TYPE = {
  MANUAL_PRODUCE: "MANUAL_PRODUCE",
  GATEPASS_ISSUE: "GATEPASS_ISSUE",
  GATEPASS_CANCEL: "GATEPASS_CANCEL",
  MANUAL_PRODUCTION_VOID: "MANUAL_PRODUCTION_VOID",
  CARTON_ADJUST_IN: "CARTON_ADJUST_IN",
  CARTON_ADJUST_OUT: "CARTON_ADJUST_OUT",
  TRANSFER_OUT: "TRANSFER_OUT",
  TRANSFER_IN: "TRANSFER_IN",
  /** A cash bill's cartons, out of the showroom (docs/65 phase 4), and back in when the bill is cancelled. */
  SHOWROOM_SALE: "SHOWROOM_SALE",
  SHOWROOM_SALE_CANCEL: "SHOWROOM_SALE_CANCEL",
  B_ADJUST_IN: "B_ADJUST_IN",
  B_ADJUST_OUT: "B_ADJUST_OUT",
  B_BILL_ISSUE: "B_BILL_ISSUE",
  B_BILL_RETURN: "B_BILL_RETURN",
} as const;

const B_BILL_TYPES: ReadonlySet<string> = new Set(["B_BILL_ISSUE", "B_BILL_RETURN"]);
const B_ADJUST_TYPES: ReadonlySet<string> = new Set(["B_ADJUST_IN", "B_ADJUST_OUT"]);
/** A B bill's movement: it names its bill (sale_voucher_id). */
export const isBBillMovement = (eventType: string): boolean => B_BILL_TYPES.has(eventType);
/** A B maal movement of any kind: B maal's own figure, never a colour's. It may go below zero (owner, 29 Dec 2026). */
export const isBStockMovement = (eventType: string): boolean => B_BILL_TYPES.has(eventType) || B_ADJUST_TYPES.has(eventType);
/** The B maal types, for SQL that keeps them apart from the colour figure. */
export const B_STOCK_EVENT_TYPES: readonly string[] = ["B_ADJUST_IN", "B_ADJUST_OUT", "B_BILL_ISSUE", "B_BILL_RETURN"];

export type CartonStockEventType = (typeof CARTON_STOCK_EVENT_TYPE)[keyof typeof CARTON_STOCK_EVENT_TYPE];

const TYPES: ReadonlySet<string> = new Set(Object.values(CARTON_STOCK_EVENT_TYPE));
const TAKES_OUT: ReadonlySet<string> = new Set([
  CARTON_STOCK_EVENT_TYPE.GATEPASS_ISSUE,
  CARTON_STOCK_EVENT_TYPE.MANUAL_PRODUCTION_VOID,
  CARTON_STOCK_EVENT_TYPE.CARTON_ADJUST_OUT,
  CARTON_STOCK_EVENT_TYPE.TRANSFER_OUT,
  CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE,
  CARTON_STOCK_EVENT_TYPE.B_ADJUST_OUT,
  CARTON_STOCK_EVENT_TYPE.B_BILL_ISSUE,
]);
const TRANSFERS: ReadonlySet<string> = new Set([CARTON_STOCK_EVENT_TYPE.TRANSFER_OUT, CARTON_STOCK_EVENT_TYPE.TRANSFER_IN]);

/** A Stock Transfer's movement: it names its transfer, line and step, and may be at any place. */
export const isCartonTransferMovement = (eventType: string): boolean => TRANSFERS.has(eventType);

const SHOWROOM_SALE_MOVES: ReadonlySet<string> = new Set([CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE, CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE_CANCEL]);

/**
 * A cash bill's movement: it names its bill and item, and is always at the showroom. Never below zero:
 * the showroom gives out only what it has received (unlike a factory gatepass, which may go ahead of production).
 */
export const isShowroomSaleMovement = (eventType: string): boolean => SHOWROOM_SALE_MOVES.has(eventType);

const ADJUSTMENTS: ReadonlySet<string> = new Set([
  CARTON_STOCK_EVENT_TYPE.CARTON_ADJUST_IN, CARTON_STOCK_EVENT_TYPE.CARTON_ADJUST_OUT,
  CARTON_STOCK_EVENT_TYPE.B_ADJUST_IN, CARTON_STOCK_EVENT_TYPE.B_ADJUST_OUT,
]);

/** An adjustment, a colour's or B maal's, must say why and who: nothing else explains it. */
export const isCartonAdjustment = (eventType: string): boolean => ADJUSTMENTS.has(eventType);

/**
 * CARTON QR IS ON HOLD (owner, 2026-11-06, docs/42 section 9): carton stock is Manual Production only
 * until the rest of the ERP is established. QR actions that would move the figure are refused, and a
 * gatepass reserves nothing for scanners. Printing labels and looking cartons up carry on.
 */
export const CARTON_QR_ON_HOLD = true;

export const isCartonStockEventType = (value: unknown): value is CartonStockEventType => typeof value === "string" && TYPES.has(value);

/** The change one movement makes to the carton figure. */
export const cartonStockDelta = (eventType: CartonStockEventType, cartons: number): number =>
  TAKES_OUT.has(eventType) ? -cartons : cartons;

/**
 * STOCK FIRST, PRODUCTION AFTER (owner, 12 Nov 2026): a gatepass, and a Stock Adjustment decrease, may take more
 * cartons than the store holds. The figure goes below zero until Manual Production records the cartons and brings
 * it back. A voided production is still refused rather than take the figure below zero. The computer that makes the
 * movement and every computer that receives it apply the same rule, so the figure agrees everywhere. (The writers
 * allow it only while carton QR is on hold: gatepassCartons.ts, cartonStockDocuments.ts, cartonStockAdjust.ts.)
 */
const MAY_GO_BELOW_ZERO: ReadonlySet<string> = new Set([CARTON_STOCK_EVENT_TYPE.GATEPASS_ISSUE, CARTON_STOCK_EVENT_TYPE.CARTON_ADJUST_OUT]);
export const cartonMovementMayGoBelowZero = (eventType: CartonStockEventType): boolean => MAY_GO_BELOW_ZERO.has(eventType);
