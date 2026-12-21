import { fromPaisa, showroomRefundSplit } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { ShowroomBill } from "./showroomBillReply";

// What cancelling a bill gives back, said before it happens (owner, 18 Dec 2026): the cash to hand back, the card and
// online money to send back, and online money never confirmed (check it arrived first). The split is @erp/domain's.

const text = copy.showroomPayment;
const rs = (paisa: number) => `Rs ${formatMoney(fromPaisa(paisa))}`;

export function refundFacts(bill: ShowroomBill): Array<{ label: string; value: string }> {
  const split = showroomRefundSplit(bill.payments);
  if (split.totalPaisa === 0) return [{ label: text.history, value: text.refundNone }];
  const facts = [
    { label: text.refundCash, paisa: split.cashPaisa },
    { label: text.refundCard, paisa: split.cardPaisa },
    { label: text.refundOnline, paisa: split.onlinePaisa },
    { label: text.refundPending, paisa: split.pendingPaisa },
  ];
  return facts.filter((fact) => fact.paisa > 0).map((fact) => ({ label: fact.label, value: rs(fact.paisa) }));
}
