import React, { useEffect, useState } from "react";
import { cartonsToPairs, fromPaisa, pairsToDozens, type ShowroomPaymentMethod } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import type { ShowroomBill, ShowroomBillPayment } from "./showroomBillReply";

// THE GOOD ENDING OF A CASH SALE (owner, 18 Dec 2026, from a "receipt print" design he sent; docs/56 Peak-End): once a
// bill is saved, or money received on it, a receipt takes the bill's right-hand panel (owner, 18 Dec 2026: no
// popup, use the panel's space), then slides away on its own:
//
//    ┊ 777 SHOWROOM · CASH SALE   SHRMBILL-00012 ┊
//    ┊ 18 Dec 2026 · Walk-in customer            ┊
//    ┊ SK6 · 7/10              12 pairs          ┊   articles and pairs only: the less is never shown (owner,
//    ┊ TOTAL                   Rs. 6,600.00      ┊   28 Nov 2026), so no line carries a rupee figure
//    ┊ Cash · Online           Rs. 6,000.00      ┊
//    ┊ STILL OWED              Rs. 600.00        ┊
//    ╰╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╮╭╯   torn edge
//   ▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀   the slot
//   ✓ SHRMBILL-00012 saved
//   [ Done ] [ Print bill ]
//
// The feed takes about 1.8 s (owner, 18 Dec 2026: an exception to docs/56's 300 ms, recorded there), the finished receipt
// stays RETURN_AFTER_MS, then slides away. A click or a key while printing shows the whole receipt at once; with
// reduced motion it is shown whole from the start and goes without moving. Every figure is the bill's.

const text = copy.showroomReceipt;
const pay = copy.showroomPayment;
const rs = (paisa: number) => `Rs. ${formatMoney(fromPaisa(paisa))}`;
const STANDING = new Set(["CONFIRMED", "UNCONFIRMED"]);
/** How long the finished receipt stays before it slides away. */
const RETURN_AFTER_MS = 2500;
/** The slide away (theme.css sr-receipt-leave, 0.3 s), with room to spare. */
const LEAVE_MS = 400;

export type ReceiptKind = "saved" | "received";

/** The methods money came by, first taken first (never the rest let go), and the change given back. */
function paymentFacts(payments: readonly ShowroomBillPayment[]): { methods: ShowroomPaymentMethod[]; changePaisa: number } {
  const standing = payments.filter((payment) => STANDING.has(payment.status) && payment.method !== "REST");
  const methods = [...new Set(standing.map((payment) => payment.method))];
  const changePaisa = standing.reduce((sum, payment) => sum + Math.max(0, (payment.tenderedPaisa ?? payment.amountPaisa) - payment.amountPaisa), 0);
  return { methods, changePaisa };
}

const Row: React.FC<{ label: string; value: string; strong?: boolean; tone?: "due" | "ok" }> = ({ label, value, strong, tone }) => (
  <div className={`sr-receipt-row${strong ? " is-strong" : ""}${tone ? ` is-${tone}` : ""}`}><dt>{label}</dt><dd>{value}</dd></div>
);

/** A walk-in's money: how it paid, its change, the rest let go, and what it still owes or that it paid in full. */
const PaidRows: React.FC<{ bill: ShowroomBill; methods: ShowroomPaymentMethod[]; changePaisa: number }> = ({ bill, methods, changePaisa }) => (
  <>
    <Row label={methods.length > 0 ? methods.map((method) => pay.methods[method]).join(" · ") : text.paid} value={rs(bill.paidPaisa + bill.unconfirmedPaisa)} />
    {changePaisa > 0 ? <Row label={pay.change} value={rs(changePaisa)} /> : null}
    {bill.letGoPaisa > 0 ? <Row label={pay.letGo} value={rs(bill.letGoPaisa)} /> : null}
    {bill.duePaisa > 0 ? <Row label={pay.due} value={rs(bill.duePaisa)} strong tone="due" /> : <Row label={text.settled} value={`✓ ${pay.paidInFull}`} strong tone="ok" />}
  </>
);

const Paper: React.FC<{ bill: ShowroomBill }> = ({ bill }) => {
  const { methods, changePaisa } = paymentFacts(bill.payments);
  return (
    <div className="sr-receipt-paper">
      <header className="sr-receipt-head">
        <div><strong>{text.brand}</strong><span>{text.kind}</span></div>
        <strong className="sr-receipt-code">{bill.code}</strong>
      </header>
      <p className="sr-receipt-meta">{formatDate(bill.businessDate, bill.businessDate)} · {bill.customerName || copy.showroomBill.walkIn}</p>
      <ul className="sr-receipt-lines">
        {bill.lines.map((line) => (
          <li key={line.id}><span>{line.article} · {line.size}</span><span>{text.pairs(cartonsToPairs(line.cartons))}</span></li>
        ))}
      </ul>
      <dl className="sr-receipt-sums">
        <Row label={text.quantity} value={text.dozens(pairsToDozens(bill.totalPairs).toLocaleString())} />
        <Row label={text.total} value={rs(bill.netPaisa)} strong />
        {bill.partyId ? <Row label={text.onLedger(bill.customerName ?? "")} value={rs(bill.netPaisa)} strong /> : <PaidRows bill={bill} methods={methods} changePaisa={changePaisa} />}
      </dl>
      {bill.unconfirmedPaisa > 0 ? <p className="sr-receipt-note">⏳ {pay.unconfirmedNote(formatMoney(fromPaisa(bill.unconfirmedPaisa)))}</p> : null}
      <p className="sr-receipt-thanks">{text.thanks}</p>
    </div>
  );
};

export interface ReceiptShown {
  bill: ShowroomBill;
  kind: ReceiptKind;
}

interface ReceiptPrintoutProps extends ReceiptShown {
  onPrint: () => void;
  onClose: () => void;
}

const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Printing, then done (the feed ended, or a click or a key skipped it), then leaving, then gone. */
function useReceiptRun(onClose: () => void) {
  const [phase, setPhase] = useState<"printing" | "done" | "leaving">("printing");
  const finish = () => setPhase((now) => (now === "printing" ? "done" : now));
  const leave = () => { if (reducedMotion()) onClose(); else setPhase("leaving"); };
  useEffect(() => {
    window.addEventListener("keydown", finish, { once: true });
    return () => window.removeEventListener("keydown", finish);
  }, []);
  useEffect(() => {
    if (phase === "printing") return undefined;
    // Done: away after a moment. Leaving: gone once it has slid away, or after LEAVE_MS if no animation ends.
    const timer = window.setTimeout(phase === "done" ? leave : onClose, phase === "done" ? RETURN_AFTER_MS : LEAVE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time it is done
  }, [phase]);
  return { phase, finish, leave };
}

/** In the bill's panel: the paper rising out of its slot, the status and the two buttons under it. */
export const ReceiptPrintout: React.FC<ReceiptPrintoutProps> = ({ bill, kind, onPrint, onClose }) => {
  const { phase, finish, leave } = useReceiptRun(onClose);
  const title = kind === "saved" ? text.savedTitle(bill.code) : text.receivedTitle(bill.code);
  return (
    <>
      <div className={`sr-receipt-dock${phase === "printing" ? "" : ` is-${phase}`}`} onPointerDown={finish} role="group" aria-label={text.label(bill.code)}>
        <div className="sr-receipt-feed" onAnimationEnd={(event) => {
          if (event.animationName === "sr-receipt-feed") finish();
        }}>
          <Paper bill={bill} />
        </div>
      </div>
      <p className={phase === "printing" ? "sr-receipt-status" : "sr-receipt-status is-done"} role="status">
        {phase === "printing" ? text.printing : title}
      </p>
      <div className="sr-receipt-actions">
        <button type="button" className="btn btn-secondary" onClick={leave}>{text.done}</button>
        <button type="button" className="btn btn-primary" onClick={() => { onPrint(); leave(); }}>{text.print}</button>
      </div>
    </>
  );
};
