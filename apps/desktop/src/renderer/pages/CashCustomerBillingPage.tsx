import React, { useCallback, useEffect, useMemo, useState } from "react";
import { fromPaisa, toPaisa } from "@erp/domain";
import { refundFacts } from "../features/showroomBill/refundFacts";
import { formatMoney } from "../app/format";
import { StateView } from "../components/shared/StateView";
import { useProgress } from "../components/shared/ProgressButton";
import { copy } from "../config/copy";
import { useNotifications } from "../state/NotificationsContext";
import { toIsoDate } from "../utils/dates";
import { BillLinesTable } from "../features/billing/BillLinesTable";
import type { BillHeaderFields } from "../features/billing/BillSummaryPanel";
import { billTotals, type PriceType } from "../features/billing/billLines";
import { useGatepassDraft } from "../features/gatepass/useGatepassDraft";
import { CashBillPanel } from "../features/showroomBill/CashBillPanel";
import { NO_POWERS, SavedBillPayments, useSavedPaymentActions } from "../features/showroomBill/BillPayments";
import { PaymentDialog } from "../features/showroomBill/PaymentDialog";
import { usePaymentDraft } from "../features/showroomBill/usePaymentDraft";
import { CancelShowroomDialog } from "../features/showroomBill/CancelShowroomDialog";
import { CashBillAlerts } from "../features/showroomBill/CashBillAlerts";
import { CashBillArticles } from "../features/showroomBill/CashBillArticles";
import { CashBillTopbar } from "../features/showroomBill/CashBillTopbar";
import { WALK_IN, type CustomerFields } from "../features/showroomBill/CustomerSection";
import { useShowroomParties } from "../features/showroomBill/useShowroomParties";
import { billLinesOf, cashBillEdit, cashBillToSave, shortColours } from "../features/showroomBill/showroomAdapters";
import type { ShowroomBill } from "../features/showroomBill/showroomBillReply";
import { printShowroomBill } from "../features/showroomBill/showroomBillPrint";
import type { ReceiptShown } from "../features/showroomBill/ReceiptPrintout";
import { sizesOfBill, sizesOfDraft, useCashBillLines } from "../features/showroomBill/useCashBillLines";
import { useShowroomBillNavigation, useShowroomStock, useShowroomWrites } from "../features/showroomBill/useShowroomBills";

// CASH CUSTOMER BILLING (owner, 17 Dec 2026; docs/65 phase 4 step 4.2): a walk-in's bill at the showroom, in one step.
// The desk picks cartons by colour in each article's grid (the factory gatepass's own parts), and each size's price
// sits at the end of its row as it is typed (owner, 18 Dec 2026: gatepass and bill merged, SizePriceColumns); the saved
// bill shows one line per article and size, without colours, at the Product List's rate. The less per pair is typed once for every line
// and may be changed on any line. Saving takes the cartons out of the showroom. No party, no ledger: the customer pays
// by any method, split, now or later (BillPayments). A saved bill may be edited (its prices, less and customer; never its
// cartons) or cancelled with a reason, its cartons back in and its money given back.
// The main process checks everything again.

interface CashCustomerBillingPageProps {
  /** A bill opened from Cash Bills: shown as saved, to print, edit or cancel. */
  openBillId?: string;
  onLeave: () => void;
}

const text = copy.showroomBill;
/** The showroom's own computer takes, confirms and reverses money on a saved bill. */
const SHOWROOM_POWERS = { take: true, confirm: true, reverse: true };
const NO_CUSTOMER: CustomerFields = { partyId: WALK_IN, customerName: "", customerPhone: "" };
const blankFields = (): BillHeaderFields => ({ voucherDate: toIsoDate(), bookNo: "", subPartyNameUrdu: "", remarks: "" });
const savedCustomer = (bill: ShowroomBill): CustomerFields => ({ partyId: bill.partyId ?? WALK_IN, customerName: bill.customerName ?? "", customerPhone: bill.customerPhone ?? "" });
const savedFields = (bill: ShowroomBill): BillHeaderFields => ({ voucherDate: bill.businessDate, bookNo: bill.bookNo ?? "", subPartyNameUrdu: "", remarks: bill.remarks ?? "" });

export const CashCustomerBillingPage: React.FC<CashCustomerBillingPageProps> = ({ openBillId, onLeave }) => {
  const { push } = useNotifications();
  const { stock, grid, reloadStock } = useShowroomStock();
  const draft = useGatepassDraft(grid);
  const [editing, setEditing] = useState<ShowroomBill | null>(null);
  const sizes = useMemo(() => (editing ? sizesOfBill(editing) : sizesOfDraft(draft.draft.articles)), [editing, draft.draft.articles]);
  const [customer, setCustomer] = useState<CustomerFields>(NO_CUSTOMER);
  const parties = useShowroomParties();
  const cash = useCashBillLines(sizes, customer.partyId);
  const pay = usePaymentDraft(toPaisa(cash.totals.net));
  const nav = useShowroomBillNavigation();
  const writes = useShowroomWrites();
  const [fields, setFields] = useState<BillHeaderFields>(blankFields);
  const [busy, setBusy] = useState(false);
  /** The receipt shown once a bill is saved or money received on it (owner, 18 Dec 2026). */
  const [receipt, setReceipt] = useState<ReceiptShown | null>(null);
  const closeReceipt = useCallback(() => setReceipt(null), []);
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState<ShowroomBill | null>(null);
  const viewing = nav.viewing;
  const locked = viewing !== null && editing === null;
  const short = useMemo(() => shortColours(draft.draft.articles), [draft.draft.articles]);
  const savedLines = useMemo(() => (viewing ? billLinesOf(viewing) : []), [viewing]);

  useEffect(() => {
    if (!openBillId) return;
    void writes.getBill(openBillId).then((found) => {
      if (found.ok) nav.show(found.value);
      else push("error", copy.toast.notFound, found.reason);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per bill asked for (the page is keyed by it)
  }, [openBillId]);

  const typed = draft.isDirty || cash.billLess > 0 || pay.typed || Object.values(customer).some((value) => value.trim() !== "");
  const mayLeaveDraft = () => viewing !== null || !typed || window.confirm(text.discardDraft);
  const pricesReady = cash.lines.length > 0 && cash.lines.every((line) => line.pairRate > 0);
  const onCredit = customer.partyId !== WALK_IN;
  const nameGiven = onCredit || customer.customerName.trim() !== "";
  const nameMissing = !nameGiven && (editing !== null || (!viewing && draft.isDirty));
  const canSave = editing
    ? pricesReady && nameGiven
    : !viewing && nameGiven && pricesReady && !cash.pricing && cash.missingRate.length === 0 && short.length === 0 && draft.draft.errorCount === 0;

  /** A different buyer starts the prices over: a party's less comes from its own rules. */
  const changeCustomer = (patch: Partial<CustomerFields>) => {
    if (patch.partyId !== undefined && patch.partyId !== customer.partyId) cash.reset();
    setCustomer((prev) => ({ ...prev, ...patch }));
  };

  const startNew = () => {
    draft.clear();
    cash.reset();
    pay.reset();
    setEditing(null);
    setCustomer(NO_CUSTOMER);
    setFields(blankFields());
    nav.close();
  };

  const startEdit = () => {
    if (!viewing) return;
    draft.clear();
    setEditing(viewing);
    cash.loadSaved(viewing);
    setCustomer(savedCustomer(viewing));
    setFields(savedFields(viewing));
  };

  /** Back to the saved bill as it is, or with what an edit or a cancel made of it. */
  const showSaved = (bill: ShowroomBill) => {
    setEditing(null);
    cash.reset();
    setCustomer(NO_CUSTOMER);
    setFields(blankFields());
    nav.show(bill);
  };

  const printBill = (bill: ShowroomBill) => { if (!printShowroomBill(bill)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked); };

  const saving = useProgress();
  /** Saves the new bill or the edit: pressed, saving, a moment of saved, then the receipt or the notice (owner, 19 Dec 2026). */
  const save = (withPayment = false) => {
    let done: ShowroomBill | null = null;
    setBusy(true);
    return saving.run(async () => {
      try {
        done = await writeBill(withPayment);
        return done !== null;
      } finally {
        if (done === null) setBusy(false);
      }
    }, () => { setBusy(false); if (done) afterSave(done); });
  };

  const writeBill = async (withPayment: boolean): Promise<ShowroomBill | null> => {
    const shared = { bookNo: fields.bookNo, remarks: fields.remarks, customer, billLess: cash.billLess, lines: cash.lines };
    const saved = editing
      ? await writes.editBill(cashBillEdit({ ...shared, billId: editing.id }))
      : await writes.saveBill(cashBillToSave({ ...shared, businessDate: fields.voucherDate, draft: draft.draft, payments: withPayment ? pay.toSend() : [] }));
    if (!saved.ok) { push("error", copy.toast.failed, saved.reason); return null; }
    return saved.value;
  };

  const afterSave = (bill: ShowroomBill) => {
    const print = { label: copy.noticeActions.printBill, onClick: () => printBill(bill) };
    if (editing) push("success", copy.toast.updated, text.edited(bill.code), undefined, print);
    else setReceipt({ bill, kind: "saved" });
    draft.clear();
    pay.reset();
    setPaying(false);
    showSaved(bill);
    void reloadStock();
  };

  const payments = useSavedPaymentActions(nav.show, (bill) => setReceipt({ bill, kind: "received" }));

  const cancelBill = async (target: ShowroomBill, reason: string): Promise<string | null> => {
    const result = await writes.cancelBill(target.id, reason);
    if (!result.ok) return result.reason;
    push("success", copy.toast.updated, text.billCancelled(target.code));
    showSaved(result.value);
    void reloadStock();
    return null;
  };

  const changePriceType = (index: number, priceType: PriceType) => {
    if (!cash.changePriceType(index, priceType) && priceType === "B_TYPE") push("warning", copy.billing.priceTypeBType, copy.billing.bTypeUnavailable);
  };

  const leave = () => {
    if (editing) { if (window.confirm(text.discardEdit)) showSaved(editing); return; }
    if (mayLeaveDraft()) onLeave();
  };

  const current = viewing?.billNumber ?? null;
  const goPrev = () => { if (mayLeaveDraft()) void nav.goTo(current === null ? nav.latest ?? 0 : current - 1); };
  const goNext = () => {
    if (current !== null && current < (nav.latest ?? 0)) void nav.goTo(current + 1);
    else if (mayLeaveDraft()) startNew();
  };

  const lines = locked ? savedLines : cash.lines;
  const linesBody = lines.length === 0 ? <StateView kind="empty" compact title={text.noLinesTitle} hint={text.noLinesHint} /> : (
    <BillLinesTable lines={lines} disabled={busy || locked} quantitySource={text.fromColours} onFieldChange={cash.changeField}
      onPriceTypeChange={changePriceType} onRemove={() => undefined} />
  );
  const shownLess = locked && viewing ? fromPaisa(viewing.billLessPerPairPaisa) : cash.billLess;

  return (
    <div className="page gatepass-page gp-compose bill-page doc-themed">
      <CashBillTopbar viewing={viewing} editing={editing !== null} canPrev={current === null ? (nav.latest ?? 0) > 0 : current > 1} canNext={viewing !== null}
        busy={busy || nav.busy} onPrev={goPrev} onNext={goNext} onGo={(typedNumber) => { if (mayLeaveDraft()) void nav.goTo(Number(typedNumber)); }}
        onEdit={startEdit} onPrint={() => viewing && printBill(viewing)} />

      <CashBillAlerts viewing={viewing} editing={editing !== null} pricing={!viewing && cash.pricing}
        missingRate={viewing ? [] : cash.missingRate} short={viewing ? [] : short} />

      <div className="gp-workspace">
        <div className="gp-work">
          {!viewing && (
            <CashBillArticles stock={stock} grid={grid} articles={draft.draft.articles} expandedArticle={draft.expandedArticle} onPick={draft.addArticle}
              onToggle={draft.toggleExpanded} onRemove={draft.removeArticle} onQuantityChange={draft.setQuantity} onRetry={() => void reloadStock()}
              lines={cash.lines} disabled={busy} onFieldChange={cash.changeField} />
          )}
          {viewing ? (
            <section className="card gp-card gp-section bill-lines-card" aria-labelledby="bill-lines-title">
              <div className="gp-section-head-row">
                <h2 className="gp-section-title" id="bill-lines-title">{copy.billing.itemsTitle} ({lines.length})</h2>
              </div>
              {linesBody}
            </section>
          ) : null}
          {viewing && !viewing.partyId ? (
            <SavedBillPayments key={viewing.id} bill={viewing} powers={editing ? NO_POWERS : SHOWROOM_POWERS} busy={busy || payments.busy}
              onReceive={(sent) => payments.receive(viewing.id, sent)} onConfirm={(id) => void payments.confirm(id)} onReverse={payments.reverse} />
          ) : null}
        </div>

        <CashBillPanel customer={locked && viewing ? savedCustomer(viewing) : customer} parties={parties.state} onRetryParties={() => void parties.retry()}
          nameMissing={nameMissing} onCustomerChange={changeCustomer}
          billLess={shownLess} onBillLessChange={cash.setBillLess} fields={locked && viewing ? savedFields(viewing) : fields}
          onFieldsChange={(patch) => setFields((prev) => ({ ...prev, ...patch }))}
          totals={locked ? billTotals(savedLines) : cash.totals} saved={Boolean(viewing)} locked={locked} busy={busy} canSave={canSave} saveState={editing || onCredit ? saving.state : "idle"}
          onSave={() => (editing || onCredit ? void save() : setPaying(true))} onCancelBill={() => { if (viewing?.status === "SAVED") setCancelling(viewing); }} onLeave={leave}
          receipt={receipt} onPrintReceipt={() => { if (receipt) printBill(receipt.bill); }} onReceiptGone={closeReceipt} />
      </div>

      {paying && !viewing && (
        <PaymentDialog title={text.paymentTitle} draft={pay} owedPaisa={toPaisa(cash.totals.net)} busy={busy} confirmState={saving.state} confirmLabel={text.saveWithPayment}
          needsPayment onConfirm={() => void save(true)} secondary={{ label: text.saveUnpaid, onClick: () => { if (!pay.typed || window.confirm(copy.showroomPayment.dropTyped)) void save(false); } }} onClose={() => setPaying(false)} />
      )}

      {cancelling && (
        <CancelShowroomDialog code={cancelling.code} facts={[{ label: copy.billing.grandTotal, value: `Rs ${formatMoney(fromPaisa(cancelling.netPaisa))}` }, ...refundFacts(cancelling)]}
          explain={text.cancelBillExplain} onCancel={(reason) => cancelBill(cancelling, reason)} onClose={() => setCancelling(null)} />
      )}

    </div>
  );
};
