import React, { useCallback, useEffect, useRef, useState } from "react";
import { StateView } from "../components/shared/StateView";
import { copy } from "../config/copy";
import { useDesktopApi } from "../hooks/useDesktopApi";
import { useNotifications } from "../state/NotificationsContext";
import { toIsoDate } from "../utils/dates";
import { BillLinesTable } from "../features/billing/BillLinesTable";
import { BillSummaryPanel, type BillHeaderFields } from "../features/billing/BillSummaryPanel";
import { GatepassBillPicker } from "../features/billing/GatepassBillPicker";
import { VoucherNavigator } from "../features/billing/VoucherNavigator";
import { billLinesFromGatepass } from "../features/billing/gatepassToVoucher";
import { priceLinesFromGatepass, useBillLines } from "../features/billing/useBillLines";
import type { PriceType } from "../features/billing/billLines";
import { CancelShowroomDialog } from "../features/showroomBill/CancelShowroomDialog";
import { billLineDrafts, billLinesOf, customerFacts, toFactoryGatepass } from "../features/showroomBill/showroomAdapters";
import type { ShowroomBill, ShowroomGatepass } from "../features/showroomBill/showroomBillReply";
import { printShowroomBill } from "../features/showroomBill/showroomBillPrint";
import { useShowroomBillNavigation, useShowroomWrites } from "../features/showroomBill/useShowroomBills";

// SHOWROOM BILL (owner, 17 Dec 2026: "same as it is in factory software, but for showroom"; docs/65 phase 4 step 4.2).
// The factory Sale Voucher screen's own parts (SaleVoucherFormPage.tsx): a bill is made from a showroom gatepass, one
// line per article and size in dozens, the quantities the gatepass's and locked, the rate from the Product List and
// the less per pair the desk's to type, NORMAL or B-TYPE. Cash: no party, no balance, no ledger. A saved bill is not
// edited; it is cancelled with a reason and its gatepass billed again. The main process checks every line again.

interface ShowroomBillPageProps {
  /** Opened from a gatepass's Make Bill: its bill, or a new one drafted from it. */
  fromGatepassId?: string;
  onLeave: () => void;
}

const text = copy.showroomBill;
const NO_BALANCE = { status: "hidden" } as const;
const blankFields = (date = toIsoDate()): BillHeaderFields => ({ voucherDate: date, bookNo: "", subPartyNameUrdu: "", remarks: "" });

export const ShowroomBillPage: React.FC<ShowroomBillPageProps> = ({ fromGatepassId, onLeave }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const nav = useShowroomBillNavigation();
  const writes = useShowroomWrites();
  const bill = useBillLines("");
  const [gatepass, setGatepass] = useState<ShowroomGatepass | null>(null);
  const [fields, setFields] = useState<BillHeaderFields>(blankFields);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<ShowroomBill | null>(null);
  const opened = useRef<string | null>(null);
  const viewing = nav.viewing;

  const showBill = useCallback((saved: ShowroomBill) => {
    setGatepass(null);
    setFields({ voucherDate: saved.businessDate, bookNo: saved.bookNo ?? "", subPartyNameUrdu: "", remarks: saved.remarks ?? "" });
    bill.load(billLinesOf(saved));
    nav.show(saved);
  }, [bill, nav]);

  const showNew = () => {
    setGatepass(null);
    setFields(blankFields());
    bill.load([]);
    nav.close();
  };

  /** The gatepass's live bill opens; an open gatepass is drafted into a new bill; a cancelled one is said so. */
  const openGatepass = async (found: ShowroomGatepass) => {
    if (found.status === "CANCELLED") { push("warning", copy.billing.gatepassCancelledTitle(found.code), copy.billing.gatepassCancelledNoBill(found.code)); return; }
    if (found.billId) {
      const saved = await writes.getBill(found.billId);
      if (saved.ok) { showBill(saved.value); push("info", copy.billing.alreadyBilledTitle, copy.billing.alreadyBilledBody(saved.value.code)); }
      return;
    }
    const { lines, missingRate } = await priceLinesFromGatepass(api, "", billLinesFromGatepass(toFactoryGatepass(found).lines));
    nav.close();
    setGatepass(found);
    setFields(blankFields(found.businessDate));
    bill.load(lines);
    push("success", copy.billing.prefilledTitle(found.code), copy.billing.prefilledBody(lines.length));
    if (missingRate.length > 0) push("warning", copy.billing.missingRateTitle, copy.billing.missingRateBody(missingRate.join(", ")), 10000);
  };

  const withBusy = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } finally { setBusy(false); }
  };

  const pickGatepass = (gatepassNumber: number) => withBusy(async () => {
    const found = await writes.getGatepassByNumber(gatepassNumber);
    if (!found.ok) push("error", copy.toast.loadFailed, found.reason);
    else if (!found.value) push("error", copy.toast.notFound, copy.billing.gatepassNumberNotFound(gatepassNumber));
    else await openGatepass(found.value);
  });

  useEffect(() => {
    if (!fromGatepassId || opened.current === fromGatepassId) return;
    opened.current = fromGatepassId;
    void withBusy(async () => {
      const found = await writes.getGatepass(fromGatepassId);
      if (found.ok) await openGatepass(found.value);
      else push("error", copy.toast.notFound, found.reason);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per gatepass asked for
  }, [fromGatepassId]);

  // A bill walked to with ‹ › shows its own lines and fields.
  useEffect(() => { if (viewing) showBill(viewing); }, [viewing]); // eslint-disable-line react-hooks/exhaustive-deps

  const mayLeaveDraft = () => !gatepass || window.confirm(copy.billing.discardDraft);
  const current = viewing?.billNumber ?? null;
  const goPrev = () => { if (mayLeaveDraft()) void nav.goTo(current === null ? nav.latest ?? 0 : current - 1); };
  const goNext = () => {
    if (current !== null && current < (nav.latest ?? 0)) void nav.goTo(current + 1);
    else if (mayLeaveDraft()) showNew();
  };

  const save = () => withBusy(async () => {
    if (!gatepass) return;
    const saved = await writes.saveBill({ gatepassId: gatepass.id, businessDate: fields.voucherDate, bookNo: fields.bookNo, remarks: fields.remarks, lines: billLineDrafts(bill.lines) });
    if (!saved.ok) { push("error", copy.toast.failed, saved.reason); return; }
    const print = { label: copy.noticeActions.printBill, onClick: () => printBill(saved.value) };
    push("success", copy.toast.created, copy.billing.created(saved.value.code), undefined, print);
    showBill(saved.value);
  });

  const printBill = (target: ShowroomBill) => { if (!printShowroomBill(target)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked); };

  const cancelBill = async (target: ShowroomBill, reason: string): Promise<string | null> => {
    const result = await writes.cancelBill(target.id, reason);
    if (!result.ok) return result.reason;
    push("success", copy.toast.updated, text.billCancelled(target.code, target.gatepassCode));
    showBill(result.value);
    return null;
  };

  const changePriceType = async (index: number, priceType: PriceType) => {
    if (!(await bill.changePriceType(index, priceType)) && priceType === "B_TYPE") push("warning", copy.billing.priceTypeBType, copy.billing.bTypeUnavailable);
  };

  const hasBill = Boolean(viewing || gatepass);
  const gatepassCode = viewing?.gatepassCode ?? gatepass?.code ?? null;
  const customer = viewing ?? gatepass;

  return (
    <div className="page gatepass-page gp-compose bill-page doc-themed">
      <header className="gp-topbar">
        <div className="gp-topbar-main">
          <h1 className="page-title">{text.billTitle}</h1>
          <div className="bill-topbar-no">
            <span className="gp-nav-prefix">No.</span>
            <strong data-testid="voucher-number">{viewing?.code ?? "—"}</strong>
            {!viewing && gatepass && <span className="bill-topbar-tag">{copy.billing.newBill}</span>}
            {viewing?.status === "CANCELLED" && <span className="badge badge-danger">✕ {text.statuses.CANCELLED}</span>}
          </div>
        </div>
        <div className="gp-topbar-actions">
          <VoucherNavigator canPrev={current === null ? (nav.latest ?? 0) > 0 : current > 1} canNext={hasBill} busy={busy || nav.busy}
            onPrev={goPrev} onNext={goNext} onGo={(typed) => { if (mayLeaveDraft()) void nav.goTo(Number(typed)); }} />
          <button type="button" className="btn btn-secondary" onClick={() => viewing && printBill(viewing)} disabled={busy || !viewing} data-testid="print-voucher">
            {copy.billing.printVoucher}
          </button>
        </div>
      </header>

      {viewing?.status === "CANCELLED" && (
        <div className="gp-alert gp-alert--warn" role="status">
          <strong>{text.statuses.CANCELLED}</strong> {viewing.cancelReason ? `— ${viewing.cancelReason}. ` : ""}{text.cancelledBillNote(viewing.gatepassCode)}
        </div>
      )}

      <div className="gp-workspace">
        <section className="card gp-card gp-section bill-lines-card" aria-labelledby="bill-lines-title">
          <div className="gp-section-head-row">
            <h2 className="gp-section-title" id="bill-lines-title">{copy.billing.itemsTitle} ({bill.lines.length})</h2>
          </div>
          {busy && !hasBill ? <StateView kind="loading" compact /> : hasBill ? (
            <BillLinesTable lines={bill.lines} disabled={busy || Boolean(viewing)} gatepassCode={gatepassCode} onFieldChange={bill.changeField}
              onPriceTypeChange={(index, type) => void changePriceType(index, type)} onRemove={() => undefined} />
          ) : (
            <GatepassBillPicker busy={busy} onPick={(n) => void pickGatepass(n)} />
          )}
        </section>

        <BillSummaryPanel party={customer ? customerFacts(customer) : null} balance={NO_BALANCE} balanceLimit={null} totals={bill.totals}
          fields={fields} onFieldsChange={(patch) => setFields((prev) => ({ ...prev, ...patch }))} saved={Boolean(viewing)} busy={busy}
          canSave={Boolean(gatepass) && !viewing && bill.lines.length > 0} onSave={() => void save()}
          onDelete={() => { if (viewing?.status === "SAVED") setCancelling(viewing); }} onCancel={onLeave} subParty={false} deleteLabel={text.cancelBill} />
      </div>

      {cancelling && (
        <CancelShowroomDialog code={cancelling.code} facts={[{ label: text.fromGatepassLabel, value: cancelling.gatepassCode }]}
          explain={text.cancelBillExplain(cancelling.gatepassCode)} onCancel={(reason) => cancelBill(cancelling, reason)} onClose={() => setCancelling(null)} />
      )}
    </div>
  );
};
