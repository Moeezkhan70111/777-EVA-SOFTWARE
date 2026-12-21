import { useMemo, useState } from "react";
import {
  SHOWROOM_PAYMENT_METHOD,
  fromPaisa,
  showroomPaymentDetails,
  settleShowroomPayments,
  typedRupeesToPaisa,
  type ShowroomPaymentDetail,
  type ShowroomPaymentDetails,
  type ShowroomPaymentEntry,
  type ShowroomPaymentMethod,
  type ShowroomSettlement,
} from "@erp/domain";
import type { ShowroomPaymentDraft } from "../../types/desktopApi";

// The payments typed on a bill before it is saved or a balance is received (owner, 17 Dec 2026). One row per method
// and amount; the arithmetic (cash last, change, balance due) is @erp/domain settleShowroomPayments, the same the main
// process checks again. A row with no amount is not a payment: an empty desk saves the bill unpaid.

/** The row that lets the leftover go (owner, 18 Dec 2026): its amount is worked out, never typed. */
export const PAY_LATER = SHOWROOM_PAYMENT_METHOD.REST;
export type PaymentChoice = ShowroomPaymentMethod;

export interface PaymentRow {
  readonly key: string;
  readonly method: PaymentChoice;
  /** As typed, in rupees. */
  readonly amount: string;
  /** The method's details as typed (the cash voucher's fields). */
  readonly details: ShowroomPaymentDetails;
}

let nextKey = 0;
const newRow = (method: ShowroomPaymentMethod = SHOWROOM_PAYMENT_METHOD.CASH): PaymentRow => ({ key: `pay-${++nextKey}`, method, amount: "", details: {} });

/** The rows with an amount, as payments, and a Rest row as what the others leave owing; null when an amount is not rupees. */
function entriesOf(rows: readonly PaymentRow[], owedPaisa: number): ShowroomPaymentEntry[] | null {
  const typed = typedEntriesOf(rows);
  if (typed === null || !rows.some((row) => row.method === PAY_LATER)) return typed;
  const left = settleShowroomPayments(owedPaisa, typed).duePaisa;
  return left > 0 ? [...typed, { method: PAY_LATER, amountPaisa: left, details: {} }] : typed;
}

function typedEntriesOf(rows: readonly PaymentRow[]): ShowroomPaymentEntry[] | null {
  const entries: ShowroomPaymentEntry[] = [];
  for (const row of rows) {
    if (row.method === PAY_LATER || row.amount.trim() === "") continue;
    const amountPaisa = typedRupeesToPaisa(row.amount);
    if (amountPaisa === null) return null;
    entries.push({ method: row.method, amountPaisa, details: showroomPaymentDetails(row.method, row.details) });
  }
  return entries;
}

export interface PaymentDraft {
  rows: readonly PaymentRow[];
  settlement: ShowroomSettlement;
  /** A typed amount that is not rupees: shown, and nothing can be saved. */
  badAmount: boolean;
  /** Something can be saved: every typed payment is valid. */
  valid: boolean;
  /** Anything typed at all. */
  typed: boolean;
  add: () => void;
  change: (key: string, patch: Partial<Omit<PaymentRow, "key">>) => void;
  /** Another method: its details start empty, as on the cash voucher. */
  setMethod: (key: string, method: PaymentChoice) => void;
  /** A row is already Rest: only one row says it. */
  hasRestRow: boolean;
  setDetail: (key: string, detail: ShowroomPaymentDetail, value: string) => void;
  remove: (key: string) => void;
  /** What is still owed put into one row (the others kept). */
  fillRest: (key: string) => void;
  reset: () => void;
  /** What the main process is sent: what was typed (cash as handed over), never the change worked out here. */
  toSend: () => ShowroomPaymentDraft[];
}

/** The payment rows against what is owed (in paisa). */
export const usePaymentDraft = (owedPaisa: number): PaymentDraft => {
  const [rows, setRows] = useState<PaymentRow[]>(() => [newRow()]);
  const entries = useMemo(() => entriesOf(rows, owedPaisa), [rows, owedPaisa]);
  const settlement = useMemo(() => settleShowroomPayments(owedPaisa, entries ?? []), [owedPaisa, entries]);
  const change = (key: string, patch: Partial<Omit<PaymentRow, "key">>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const fillRest = (key: string) => {
    const others = settleShowroomPayments(owedPaisa, typedEntriesOf(rows.filter((row) => row.key !== key)) ?? []);
    change(key, { amount: String(fromPaisa(Math.max(0, others.duePaisa))) });
  };
  return {
    rows,
    settlement,
    badAmount: entries === null,
    valid: entries !== null && settlement.problem === null,
    typed: rows.some((row) => row.method === PAY_LATER || row.amount.trim() !== "" || Object.values(row.details).some((value) => (value ?? "").trim() !== "")),
    hasRestRow: rows.some((row) => row.method === PAY_LATER),
    add: () => setRows((current) => [...current, newRow(SHOWROOM_PAYMENT_METHOD.BANK)]),
    change,
    setMethod: (key, method) => change(key, method === PAY_LATER ? { method, amount: "", details: {} } : { method, details: {} }),
    setDetail: (key, detail, value) =>
      setRows((current) => current.map((row) => (row.key === key ? { ...row, details: { ...row.details, [detail]: value } } : row))),
    remove: (key) => setRows((current) => (current.length > 1 ? current.filter((row) => row.key !== key) : [newRow()])),
    fillRest,
    reset: () => setRows([newRow()]),
    toSend: () => (entries ?? []).map((entry) => ({ method: entry.method, amountPaisa: entry.amountPaisa, details: entry.details ?? {} })),
  };
};
