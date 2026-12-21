import React from "react";
import { SHOWROOM_METHOD_DETAILS, SHOWROOM_PAYMENT_METHODS, fromPaisa } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { PAY_LATER, type PaymentChoice, type PaymentDraft } from "./usePaymentDraft";

// Taking the money for a cash bill, as at a checkout counter (owner, 17-18 Dec 2026; docs/56):
//
//   TO RECEIVE                                   ALREADY PAID
//   Rs. 6,600.00                                 Rs. 1,000.00          (one focus: the figure to collect)
//   PAID BY               AMOUNT (RS.)
//   ┌ 1 [ Cash ▾ ]        [   5,000 ] [All due] ✕ ┐    one box per payment (common region), and under its
//   │   Bank / account title · Cheque no. …       │    row only the details its method asks (progressive
//   └─────────────────────────────────────────────┘    disclosure), the cash voucher's own fields
//   + Add payment
//   PAID NOW  Rs 5,000 │ CHANGE  Rs 400 │ STILL OWED  Rs 1,600 / ✓ Paid in full      (one strip, the outcome last)
//
// The figures are the draft's (@erp/domain settleShowroomPayments); the main process checks them again.

interface PaymentEditorProps {
  draft: PaymentDraft;
  /** What the bill owes before these payments, in paisa: its total, or its balance when settling later. */
  owedPaisa: number;
  /** Set when settling: what the bill had already taken. */
  alreadyPaidPaisa?: number;
  disabled: boolean;
}

const text = copy.showroomPayment;
const rs = (paisa: number) => `Rs. ${formatMoney(fromPaisa(paisa))}`;
const detailWords = copy.cashVoucher.detail;

/** The details the row's method asks (none for cash, card and rest), each with its own label. */
const Details: React.FC<{ draft: PaymentDraft; index: number; disabled: boolean }> = ({ draft, index, disabled }) => {
  const row = draft.rows[index]!;
  if (row.method === PAY_LATER) return null;
  const fields = SHOWROOM_METHOD_DETAILS[row.method];
  if (fields.length === 0) return null;
  return (
    <fieldset className="sr-pay-details">
      <legend className="sr-only">{text.detailsOf(index + 1)}</legend>
      {fields.map((field) => (
        <label key={field} className="sr-pay-detail">
          <span>{detailWords[field]}</span>
          <input className="form-input" type={field === "chequeDate" ? "date" : "text"} maxLength={60} disabled={disabled}
            aria-label={text.detailLabel(index + 1, detailWords[field])} value={row.details[field] ?? ""}
            onChange={(event) => draft.setDetail(row.key, field, event.target.value)} />
        </label>
      ))}
    </fieldset>
  );
};

/** In a Rest row, in place of the amount: what is let go, worked out, never typed. */
const RestAmount: React.FC<{ letGoPaisa: number }> = ({ letGoPaisa }) => (
  <div className="sr-pay-rest-cell" role="status" aria-label={text.letGoLabel(formatMoney(fromPaisa(letGoPaisa)))}>
    <span className="badge badge-info">{text.restBadge}</span>
    <strong className="sr-pay-rest-amount">{rs(letGoPaisa)}</strong>
  </div>
);

const Entry: React.FC<{ draft: PaymentDraft; index: number; disabled: boolean }> = ({ draft, index, disabled }) => {
  const row = draft.rows[index]!;
  const n = index + 1;
  return (
    <li className="sr-pay-entry">
      <div className="sr-pay-row">
        <span className="sr-pay-no" aria-hidden="true">{n}</span>
        <select className="form-input sr-pay-method" aria-label={text.methodLabel(n)} value={row.method} disabled={disabled}
          onChange={(event) => draft.setMethod(row.key, event.target.value as PaymentChoice)}>
          {SHOWROOM_PAYMENT_METHODS.map((method) => (
            <option key={method} value={method} disabled={method === PAY_LATER && draft.hasRestRow && row.method !== PAY_LATER}>{text.methods[method]}</option>
          ))}
        </select>
        {row.method === PAY_LATER ? <RestAmount letGoPaisa={draft.settlement.letGoPaisa} /> : (
          <>
            <input className="form-input sr-pay-amount" inputMode="decimal" aria-label={text.amountLabel(n)} disabled={disabled}
              placeholder={row.method === "CASH" ? text.cashPlaceholder : text.amountPlaceholder} value={row.amount}
              onChange={(event) => draft.change(row.key, { amount: event.target.value })} />
            <button type="button" className="btn btn-secondary sr-pay-rest" aria-label={text.payRestLabel(n)} disabled={disabled} onClick={() => draft.fillRest(row.key)}>
              {text.payRest}
            </button>
          </>
        )}
        <button type="button" className="sr-pay-remove" aria-label={text.removePayment(n)} title={text.removePayment(n)} disabled={disabled} onClick={() => draft.remove(row.key)}>×</button>
      </div>
      <Details draft={draft} index={index} disabled={disabled} />
    </li>
  );
};

/** The figure to collect, large (Von Restorff), and what was taken before when a balance is settled. */
const Hero: React.FC<{ owedPaisa: number; alreadyPaidPaisa?: number }> = ({ owedPaisa, alreadyPaidPaisa }) => (
  <dl className="sr-pay-hero">
    <div><dt>{alreadyPaidPaisa === undefined ? text.toReceive : text.balanceToReceive}</dt><dd className="sr-pay-hero-figure">{rs(owedPaisa)}</dd></div>
    {alreadyPaidPaisa !== undefined ? <div className="sr-pay-hero-side"><dt>{text.alreadyPaid}</dt><dd>{rs(alreadyPaidPaisa)}</dd></div> : null}
  </dl>
);

/** What these payments come to, the outcome last: still owed (and how to let it go), or paid in full. */
const Totals: React.FC<{ draft: PaymentDraft }> = ({ draft }) => {
  const { settlement } = draft;
  const owing = settlement.duePaisa > 0;
  return (
    <div className="sr-pay-totals">
      <dl className="sr-pay-sums">
        <div><dt>{text.received}</dt><dd>{rs(settlement.receivedPaisa)}</dd></div>
        {settlement.letGoPaisa > 0 ? <div className="is-let-go"><dt>{text.letGo}</dt><dd>{rs(settlement.letGoPaisa)}</dd></div> : null}
        {settlement.changePaisa > 0 ? <div className="is-change"><dt>{text.change}</dt><dd>{rs(settlement.changePaisa)}</dd></div> : null}
        <div className={owing ? "sr-pay-outcome is-due" : "sr-pay-outcome is-paid"} role="status"
          aria-label={owing ? text.restLabel(formatMoney(fromPaisa(settlement.duePaisa))) : text.paidInFull}>
          <dt>{text.due}</dt>
          <dd>{owing ? rs(settlement.duePaisa) : `✓ ${text.paidInFull}`}</dd>
        </div>
      </dl>
      {owing && !draft.badAmount && !draft.hasRestRow ? <p className="bill-field-hint sr-pay-hint">{text.restNote}</p> : null}
    </div>
  );
};

export const PaymentEditor: React.FC<PaymentEditorProps> = ({ draft, owedPaisa, alreadyPaidPaisa, disabled }) => {
  const problem = draft.badAmount ? text.amountInvalid : draft.settlement.problem;
  return (
    <div className="sr-pay">
      <Hero owedPaisa={owedPaisa} alreadyPaidPaisa={alreadyPaidPaisa} />
      <section className="sr-pay-entries" aria-label={text.paymentsTitle}>
        <div className="sr-pay-heads" aria-hidden="true"><span>{text.headPaidBy}</span><span>{text.headAmount}</span></div>
        <ol className="sr-pay-list-edit">
          {draft.rows.map((row, index) => <Entry key={row.key} draft={draft} index={index} disabled={disabled} />)}
        </ol>
        <button type="button" className="btn btn-secondary sr-pay-add" disabled={disabled} onClick={draft.add}>{text.addPayment}</button>
      </section>
      {problem ? <p className="gp-alert gp-alert--warn" role="alert">⚠ {problem}</p> : null}
      <Totals draft={draft} />
      {!draft.typed && alreadyPaidPaisa === undefined ? <p className="bill-field-hint">{text.unpaidHint}</p> : null}
    </div>
  );
};
