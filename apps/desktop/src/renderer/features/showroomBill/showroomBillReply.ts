import { SHOWROOM_BILL_STATUS, SHOWROOM_GATEPASS_STATUS, type ShowroomBillStatus, type ShowroomGatepassStatus } from "@erp/domain";
import { copy } from "../../config/copy";

// What the showroom's gatepass and bill screens read from the main process, checked at the boundary (R25). Every
// figure is the main process's (packages/data showroomGatepasses.ts / showroomBills.ts); money in paisa.

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

export interface ShowroomGatepassLine {
  readonly id: string;
  readonly lineNo: number;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly groupName: string | null;
  readonly cartons: number;
  readonly storeQuantityAtCreation: number;
}

export interface ShowroomGatepass {
  readonly id: string;
  readonly gatepassNumber: number;
  readonly code: string;
  readonly status: ShowroomGatepassStatus;
  readonly businessDate: string;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly totalCartons: number;
  readonly remarks: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly cancelledBy: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly billId: string | null;
  readonly billCode: string | null;
  /** Empty in a list: only one gatepass read alone carries its lines. */
  readonly lines: readonly ShowroomGatepassLine[];
}

export interface ShowroomBillLine {
  readonly id: string;
  readonly lineNo: number;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly priceType: "NORMAL" | "B_TYPE";
  readonly cartons: number;
  readonly pairRatePaisa: number;
  readonly lessPerPairPaisa: number;
  readonly amountPaisa: number;
  readonly netPaisa: number;
}

export interface ShowroomBill {
  readonly id: string;
  readonly billNumber: number;
  readonly code: string;
  readonly status: ShowroomBillStatus;
  readonly gatepassId: string;
  readonly gatepassCode: string;
  readonly businessDate: string;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly bookNo: string | null;
  readonly totalPairs: number;
  readonly grossPaisa: number;
  readonly lessPaisa: number;
  readonly netPaisa: number;
  readonly remarks: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly cancelledBy: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly lines: readonly ShowroomBillLine[];
}

type Shape = Record<string, (value: unknown) => boolean>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): boolean => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isText = (value: unknown): boolean => typeof value === "string";
const isTextOrNull = (value: unknown): boolean => value === null || isText(value);
const isOneOf = (values: readonly string[]) => (value: unknown): boolean => typeof value === "string" && values.includes(value);

const GATEPASS_LINE: Shape = {
  id: isText, lineNo: isCount, productVariantId: isText, article: isText, size: isText, color: isText,
  groupName: isTextOrNull, cartons: isCount, storeQuantityAtCreation: isCount,
};
const GATEPASS: Shape = {
  id: isText, gatepassNumber: isCount, code: isText, status: isOneOf(Object.values(SHOWROOM_GATEPASS_STATUS)), businessDate: isText,
  customerName: isTextOrNull, customerPhone: isTextOrNull, totalCartons: isCount, remarks: isTextOrNull, createdBy: isText, createdAt: isText,
  cancelledBy: isTextOrNull, cancelledAt: isTextOrNull, cancelReason: isTextOrNull, billId: isTextOrNull, billCode: isTextOrNull,
};
const BILL_LINE: Shape = {
  id: isText, lineNo: isCount, productVariantId: isText, article: isText, size: isText, priceType: isOneOf(["NORMAL", "B_TYPE"]),
  cartons: isCount, pairRatePaisa: isCount, lessPerPairPaisa: isCount, amountPaisa: isCount, netPaisa: isCount,
};
const BILL: Shape = {
  id: isText, billNumber: isCount, code: isText, status: isOneOf(Object.values(SHOWROOM_BILL_STATUS)), gatepassId: isText, gatepassCode: isText,
  businessDate: isText, customerName: isTextOrNull, customerPhone: isTextOrNull, bookNo: isTextOrNull, totalPairs: isCount, grossPaisa: isCount,
  lessPaisa: isCount, netPaisa: isCount, remarks: isTextOrNull, createdBy: isText, createdAt: isText, cancelledBy: isTextOrNull,
  cancelledAt: isTextOrNull, cancelReason: isTextOrNull,
};

const fits = (value: unknown, shape: Shape): value is Record<string, unknown> =>
  isRecord(value) && Object.entries(shape).every(([field, check]) => check(value[field]));

/** A document with its lines, every field checked against its shape; null when anything does not fit. */
function readDocument<T>(value: unknown, shape: Shape, lineShape: Shape): T | null {
  if (!fits(value, shape)) return null;
  const lines = value.lines === undefined ? [] : value.lines;
  if (!Array.isArray(lines) || !lines.every((line) => fits(line, lineShape))) return null;
  return { ...value, lines } as T;
}

const failed = (reply: unknown): { ok: false; reason: string } => ({
  ok: false,
  reason: isRecord(reply) && typeof reply.reason === "string" ? reply.reason : copy.showroomBill.failed,
});

/** One document as a write or a read answers it; null when a read by number finds none. */
function parseOne<T>(reply: unknown, key: string, shape: Shape, lineShape: Shape): Checked<T | null> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  if (reply[key] === null) return { ok: true, value: null };
  const document = readDocument<T>(reply[key], shape, lineShape);
  return document ? { ok: true, value: document } : { ok: false, reason: copy.showroomBill.unreadable };
}

/** A write's or an id read's answer: the document must be there. */
function required<T>(checked: Checked<T | null>): Checked<T> {
  if (!checked.ok) return checked;
  return checked.value === null ? { ok: false, reason: copy.showroomBill.unreadable } : { ok: true, value: checked.value };
}

export const parseGatepassReply = (reply: unknown): Checked<ShowroomGatepass> => required(parseOne<ShowroomGatepass>(reply, "gatepass", GATEPASS, GATEPASS_LINE));
export const parseMaybeGatepassReply = (reply: unknown): Checked<ShowroomGatepass | null> => parseOne<ShowroomGatepass>(reply, "gatepass", GATEPASS, GATEPASS_LINE);
export const parseBillReply = (reply: unknown): Checked<ShowroomBill> => required(parseOne<ShowroomBill>(reply, "bill", BILL, BILL_LINE));
export const parseMaybeBillReply = (reply: unknown): Checked<ShowroomBill | null> => parseOne<ShowroomBill>(reply, "bill", BILL, BILL_LINE);

/** The highest number on a page of documents, or 0 when there are none: where the ‹ › navigator starts. */
export function parseLatestNumber(reply: unknown, listKey: "gatepasses" | "bills", numberKey: "gatepassNumber" | "billNumber"): number | null {
  if (!isRecord(reply) || reply.accepted !== true || !isRecord(reply.page)) return null;
  const rows = reply.page[listKey];
  if (!Array.isArray(rows)) return null;
  return Math.max(0, ...rows.map((row) => (isRecord(row) && isCount(row[numberKey]) ? Number(row[numberKey]) : 0)));
}
