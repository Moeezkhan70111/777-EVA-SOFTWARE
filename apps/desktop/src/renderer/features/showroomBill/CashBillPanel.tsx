import React from "react";
import { copy } from "../../config/copy";
import { BillActionsRow, BillFieldsGrid, BillTotalsList, type BillHeaderFields } from "../billing/BillSummaryPanel";
import type { BillTotals } from "../billing/billLines";
import { BillLessField } from "./BillLessField";
import { PaymentTermBadge } from "./PaymentTermBadge";
import type { ProgressState } from "../../components/shared/ProgressButton";
import { CustomerSection, WALK_IN, buyerName, type CustomerFields } from "./CustomerSection";
import type { ShowroomPartiesState } from "./useShowroomParties";
import { ReceiptPrintout, type ReceiptShown } from "./ReceiptPrintout";

// THE CASH BILL'S RIGHT-HAND PANEL: the factory bill's panel (same parts, R1) with the walk-in customer and the less
// per pair above the date. After a save or a payment the receipt takes the whole panel (owner, 18 Dec 2026: "use this
// space … animation comes → again this page appears") and the panel comes back by itself.
//
// Fields in the order the desk fills them, sized by weight (owner, 19 Dec 2026):
//   [ Customer: Walk-in customer ▾ ......... ]   who (owner, 20 Dec 2026): a walk-in, or a Showroom-allowed party
//   [ Customer name ........................ ]   a walk-in only: typed, names run long
//   [ Phone          ] [ Bill Less           ]   a walk-in only: the less is the one field that moves money
//                                                 (a party's less comes from its discount rules, line by line)
//   [ Date           ] [ Book No             ]   date is today already; both rarely touched
//   [ Remarks .............................. ]   free text, needs the width

interface CashBillPanelProps {
  customer: CustomerFields;
  parties: ShowroomPartiesState;
  onRetryParties: () => void;
  nameMissing: boolean;
  onCustomerChange: (patch: Partial<CustomerFields>) => void;
  billLess: number;
  onBillLessChange: (value: number) => void;
  fields: BillHeaderFields;
  onFieldsChange: (patch: Partial<BillHeaderFields>) => void;
  totals: BillTotals;
  saved: boolean;
  locked: boolean;
  busy: boolean;
  canSave: boolean;
  saveState: ProgressState;
  onSave: () => void;
  onCancelBill: () => void;
  onLeave: () => void;
  receipt: ReceiptShown | null;
  onPrintReceipt: () => void;
  onReceiptGone: () => void;
}

export const CashBillPanel: React.FC<CashBillPanelProps> = (props) => {
  const { receipt, busy, locked } = props;
  const onCredit = props.customer.partyId !== WALK_IN;
  if (receipt) {
    return (
      <aside className="card gp-card gp-summary bill-summary sr-receipt-panel" aria-label={copy.billing.voucherDetails} data-testid="bill-summary">
        <ReceiptPrintout key={`${receipt.bill.id} ${receipt.kind}`} bill={receipt.bill} kind={receipt.kind} onPrint={props.onPrintReceipt} onClose={props.onReceiptGone} />
      </aside>
    );
  }
  return (
    <aside className="card gp-card gp-summary bill-summary sr-bill-panel" aria-label={copy.billing.voucherDetails} data-testid="bill-summary">
      <div className="sr-panel-head"><PaymentTermBadge onCredit={onCredit} /></div>
      <BillFieldsGrid fields={props.fields} onFieldsChange={props.onFieldsChange} saved={props.saved} busy={busy} subParty={false} fieldsLocked={locked}
        extraFields={(
          <>
            <CustomerSection fields={props.customer} parties={props.parties} onRetryParties={props.onRetryParties} nameMissing={props.nameMissing}
              disabled={busy || locked} buyerLocked={props.saved} onChange={props.onCustomerChange} />
            {onCredit
              ? <p className="sr-field-note bill-field-wide">{copy.showroomBill.partyLessNote(buyerName(props.parties, props.customer))}</p>
              : <BillLessField value={props.billLess} disabled={busy || locked} onChange={props.onBillLessChange} />}
          </>
        )} />
      <BillTotalsList totals={props.totals} saved={props.saved} />
      <BillActionsRow saved={props.saved} busy={busy} canSave={props.canSave} onSave={props.onSave} onDelete={props.onCancelBill} onCancel={props.onLeave}
        deleteLabel={copy.showroomBill.cancelBill} fieldsLocked={locked} saveState={props.saveState}
        saveLabel={onCredit && !props.saved ? copy.showroomBill.saveOnCredit : undefined} />
    </aside>
  );
};
