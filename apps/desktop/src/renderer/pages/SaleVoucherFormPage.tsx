import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppRoute } from "../app/routes";
import { useDesktopApi } from "../hooks/useDesktopApi";
import { REQUEST_STORAGE_KEY, useLeftoverRequest, useRequestId } from "../hooks/useRequestId";
import type { Gatepass, Party, SaleVoucher } from "../types/desktopApi";
import { useNotifications } from "../state/NotificationsContext";
import { copy } from "../config/copy";
import { toIsoDate } from "../utils/dates";
import { formatWholeMoney } from "../app/format";
import { openSaleVoucherPrintWindow } from "../utils/saleVoucherPrint";
import { GatepassLinkBanner, type GatepassLink } from "../features/billing/GatepassLinkBanner";
import { BBillComposer } from "../features/billing/BBillComposer";
import { voucherDraftFromGatepass } from "../features/billing/gatepassToVoucher";
import { isBBillLines, type BillLine } from "../features/billing/billLines";
import { priceLinesFromGatepass, priceSavedLines, useBillLines } from "../features/billing/useBillLines";
import { useVoucherList } from "../features/billing/useVoucherList";
import { BillLinesTable } from "../features/billing/BillLinesTable";
import { BillSummaryPanel, type BillHeaderFields } from "../features/billing/BillSummaryPanel";
import { VoucherNavigator } from "../features/billing/VoucherNavigator";
import { GatepassBillPicker } from "../features/billing/GatepassBillPicker";
import { StateView } from "../components/shared/StateView";
import { usePartyBalance } from "../features/parties/usePartyBalance";
import type { PartyFacts } from "../features/parties/PartyCard";
import { CartonCloudOffNotice } from "../features/sync/CartonCloudOffNotice";

// The bill (sale voucher). Every bill is made from a gatepass: the desk opens the gatepass
// notice (or types its number), the party, date and lines fill in — one line per article +
// size, in dozens, at the party's rate less the party's discount — then checks, saves and
// prints. Nothing is written until Save. Saved bills are walked with ‹ ›.
//
//   Gatepass ──▶ draft lines (features/billing) ──▶ Save ──▶ sale voucher + dispatch session

interface SaleVoucherFormPageProps {
  voucherId?: string;
  /** Opened from a gatepass notice: pre-fill a new bill from it, or open the bill already made from it. */
  fromGatepassId?: string;
  /** Session token for the gatepass read (the main process authorises it). */
  token?: string;
  onNavigate: (route: AppRoute) => void;
  /** A bill's gatepass QR scanned into the No. box: open that gatepass on the Gatepass page (owner, 26 Nov 2026). */
  onOpenGatepass?: (gatepassId: string) => void;
}

const blankFields = (): BillHeaderFields => ({ voucherDate: toIsoDate(), bookNo: "", subPartyNameUrdu: "", remarks: "" });

export const SaleVoucherFormPage: React.FC<SaleVoucherFormPageProps> = ({ voucherId, fromGatepassId, token, onNavigate, onOpenGatepass }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const vouchers = useVoucherList();

  const [voucherNumber, setVoucherNumber] = useState("");
  const [activeId, setActiveId] = useState<string | undefined>(voucherId);
  const [curIdx, setCurIdx] = useState(-1);
  const [partyId, setPartyId] = useState("");
  /** Name, code and city as the document carries them (a saved bill has only the name). */
  const [partySnapshot, setPartySnapshot] = useState<PartyFacts | null>(null);
  /** The party's master record, for the code, city and credit limit the document lacks. */
  const [partyMaster, setPartyMaster] = useState<Party | null>(null);
  const [fields, setFields] = useState<BillHeaderFields>(blankFields);
  /** The gatepass this bill is (being) made from; its status decides whether the bill may stand. */
  const [gatepassLink, setGatepassLink] = useState<GatepassLink | null>(null);
  /** Starts busy when something is to be opened, so the gatepass picker does not flash first. */
  const [loading, setLoading] = useState(Boolean(voucherId || fromGatepassId));
  const bill = useBillLines(partyId);
  const [billsSaved, setBillsSaved] = useState(0);
  const balance = usePartyBalance(partyId, billsSaved);

  const [billNotEntered, setBillNotEntered] = useState(false);
  /** A new B bill on screen: no gatepass, the party and lines picked here (owner, 28 Dec 2026). */
  const [bBill, setBBill] = useState(false);
  /** The gatepass already opened on this mount, so StrictMode's double effect fills the form once. */
  const openedGatepassRef = useRef<string | null>(null);
  /** One press of Save, one request id, for a bill typed by hand (hooks/useRequestId.ts). */
  const request = useRequestId(REQUEST_STORAGE_KEY.SALE_VOUCHER);
  useLeftoverRequest(REQUEST_STORAGE_KEY.SALE_VOUCHER, (id) => api.findSaleVoucherByRequest(id), (label) =>
    push("warning", copy.requests.lastSaveTitle, copy.requests.lastSaveBody(label))
  );
  /** Held at once, not on the next render: a second click in the same instant does nothing (state is too late). */
  const savingNow = useRef(false);
  const hasBill = Boolean(activeId) || gatepassLink !== null || bBill;
  // A B bill keeps its own look once saved and when opened again: no gatepass, and every line B-type (owner, 29 Dec 2026).
  const savedBBill = Boolean(activeId) && gatepassLink === null && isBBillLines(bill.lines);
  const showsBBill = (bBill && !activeId) || savedBBill;

  // ── the party's master record: code, city and credit limit ───────────────
  useEffect(() => {
    setPartyMaster(null);
    if (!partyId) return;
    let cancelled = false;
    void api.getParty(partyId).then((party) => {
      if (!cancelled && party) setPartyMaster(party);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [api, partyId]);

  const partyFacts = useMemo<PartyFacts | null>(() => {
    if (!partySnapshot) return null;
    return { partyName: partySnapshot.partyName, partyCode: partySnapshot.partyCode || partyMaster?.partyCode || "", city: partySnapshot.city ?? partyMaster?.city ?? null };
  }, [partySnapshot, partyMaster]);
  const balanceLimit = partyMaster?.balanceLimit ?? null;

  // ── one bill on screen ────────────────────────────────────────────────────
  // A saved bill's less follows the party's rules as they stand when it is opened.
  const showVoucher = async (voucher: SaleVoucher, index: number) => {
    // A gatepass's generated bill has no lines until it is entered: the gatepass says what they are.
    const notEntered = voucher.lineItems.length === 0 && Boolean(voucher.gatepassId) && voucher.gatepassStatus === "CREATED";
    const lines = notEntered ? await linesOfGatepass(voucher.gatepassId ?? "") : await priceSavedLines(api, voucher.partyId, voucher.lineItems);
    setBillNotEntered(notEntered);
    setBBill(false);
    setVoucherNumber(voucher.voucherNumber);
    setPartyId(voucher.partyId);
    setPartySnapshot({ partyName: voucher.partyName, partyCode: "" });
    setFields({ voucherDate: voucher.voucherDate, bookNo: voucher.bookNo ?? "", subPartyNameUrdu: voucher.subPartyNameUrdu ?? "", remarks: voucher.remarks ?? "" });
    setGatepassLink(voucher.gatepassId && voucher.gatepassCode ? { id: voucher.gatepassId, code: voucher.gatepassCode, status: voucher.gatepassStatus ?? "CREATED" } : null);
    bill.load(lines);
    setActiveId(voucher.id);
    setCurIdx(index);
  };

  const linesOfGatepass = async (gatepassId: string): Promise<BillLine[]> => {
    const gatepass = await api.getGatepass(gatepassId, { token });
    if (!gatepass) return [];
    const draft = voucherDraftFromGatepass(gatepass);
    const { lines, missingRate } = await priceLinesFromGatepass(api, draft.partyId, draft.lines);
    if (missingRate.length > 0) push("warning", copy.billing.missingRateTitle, copy.billing.missingRateBody(missingRate.join(", ")), 10000);
    return lines;
  };

  const showDraft = (gatepass: Gatepass, lines: BillLine[], nextNumber: string, index: number) => {
    const draft = voucherDraftFromGatepass(gatepass);
    setVoucherNumber(nextNumber);
    setPartyId(draft.partyId);
    setPartySnapshot({ partyName: gatepass.partyName, partyCode: gatepass.partyCode, city: gatepass.partyCity });
    setFields({ voucherDate: draft.voucherDate, bookNo: "", subPartyNameUrdu: "", remarks: "" });
    setGatepassLink({ id: gatepass.id, code: gatepass.code, status: gatepass.status });
    setBBill(false);
    bill.load(lines);
    setActiveId(undefined);
    setCurIdx(index);
  };

  /** Nothing on screen: the next bill starts from a gatepass number. */
  const showNew = (nextNumber: string | null, index: number) => {
    request.renew();
    if (nextNumber !== null) setVoucherNumber(nextNumber);
    setPartyId("");
    setPartySnapshot(null);
    setFields(blankFields());
    setGatepassLink(null);
    setBBill(false);
    bill.load([]);
    setActiveId(undefined);
    setCurIdx(index);
  };

  /** Make B Bill: a blank bill with the next number, its party and lines picked on screen. */
  const startBBill = async () => {
    const snapshot = await vouchers.refresh();
    showNew(snapshot.nextNumber, snapshot.ids.length);
    setBBill(true);
  };

  const pickBParty = (party: Party) => {
    setPartyId(party.id);
    setPartySnapshot({ partyName: party.partyName, partyCode: party.partyCode, city: party.city });
  };

  const loadVoucher = async (id: string, index?: number): Promise<SaleVoucher | null> => {
    setLoading(true);
    try {
      const voucher = await api.getSaleVoucher(id);
      if (!voucher) return null;
      await showVoucher(voucher, index ?? vouchers.ids.indexOf(id));
      return voucher;
    } catch {
      push("error", copy.toast.loadFailed, "Could not load voucher");
      return null;
    } finally {
      setLoading(false);
    }
  };

  // ── from a gatepass ───────────────────────────────────────────────────────
  // The bill already made from the gatepass opens; otherwise a new one is drafted from it.
  const openExistingBill = async (gatepassId: string): Promise<boolean> => {
    const existing = await api.findSaleVoucherByGatepass(gatepassId);
    if (!existing) return false;
    const snapshot = await vouchers.refresh();
    const voucher = await loadVoucher(existing.id, snapshot.ids.indexOf(existing.id));
    if (voucher && voucher.lineItems.length === 0 && voucher.gatepassStatus === "CREATED") {
      push("success", copy.billing.prefilledTitle(voucher.gatepassCode ?? ""), copy.billing.enterGeneratedBill);
      return true;
    }
    // The cancelled-gatepass banner says everything when that is the case.
    if (voucher?.gatepassStatus !== "CANCELLED") push("info", copy.billing.alreadyBilledTitle, copy.billing.alreadyBilledBody(existing.voucherNumber));
    return true;
  };

  const draftFromGatepass = async (gatepass: Gatepass) => {
    if (gatepass.status === "CANCELLED") {
      push("warning", copy.billing.gatepassCancelledTitle(gatepass.code), copy.billing.gatepassCancelledNoBill(gatepass.code));
      return;
    }
    const draft = voucherDraftFromGatepass(gatepass);
    const { lines, missingRate } = await priceLinesFromGatepass(api, draft.partyId, draft.lines);
    const snapshot = await vouchers.refresh();
    showDraft(gatepass, lines, snapshot.nextNumber, snapshot.ids.length);
    push("success", copy.billing.prefilledTitle(gatepass.code), copy.billing.prefilledBody(lines.length));
    if (missingRate.length > 0) push("warning", copy.billing.missingRateTitle, copy.billing.missingRateBody(missingRate.join(", ")), 10000);
  };

  const openFromGatepassId = async (gatepassId: string) => {
    setLoading(true);
    try {
      if (await openExistingBill(gatepassId)) return;
      const gatepass = await api.getGatepass(gatepassId, { token });
      if (!gatepass) { push("error", copy.toast.notFound, copy.billing.gatepassNotFound); return; }
      await draftFromGatepass(gatepass);
    } catch (err) {
      push("error", copy.toast.loadFailed, err instanceof Error ? err.message : "Could not open the gatepass");
    } finally {
      setLoading(false);
    }
  };

  const billGatepassNumber = async (gatepassNumber: number) => {
    setLoading(true);
    try {
      const gatepass = await api.getGatepassByNumber(gatepassNumber, { token });
      if (!gatepass) { push("error", copy.toast.notFound, copy.billing.gatepassNumberNotFound(gatepassNumber)); return; }
      if (await openExistingBill(gatepass.id)) return;
      await draftFromGatepass(gatepass);
    } catch (err) {
      push("error", copy.toast.loadFailed, err instanceof Error ? err.message : "Could not open the gatepass");
    } finally {
      setLoading(false);
    }
  };

  // ── on mount ──────────────────────────────────────────────────────────────
  // A gatepass notice takes its own path below (it refreshes the list itself).
  useEffect(() => {
    if (!voucherId && fromGatepassId) return;
    void (async () => {
      setLoading(true);
      try {
        const snapshot = await vouchers.refresh();
        if (voucherId) await loadVoucher(voucherId, snapshot.ids.indexOf(voucherId));
        else showNew(snapshot.nextNumber, snapshot.ids.length);
      } catch {
        push("error", copy.toast.loadFailed, "Could not load form data");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherId]);

  useEffect(() => {
    if (!fromGatepassId || openedGatepassRef.current === fromGatepassId) return;
    openedGatepassRef.current = fromGatepassId;
    void openFromGatepassId(fromGatepassId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromGatepassId]);

  // ── navigation ────────────────────────────────────────────────────────────
  /** An unsaved draft with lines is not left silently. */
  const mayLeaveDraft = () => activeId || bill.lines.length === 0 || window.confirm(copy.billing.discardDraft);

  const goPrev = async () => {
    if (curIdx <= 0) { push("warning", copy.billing.firstVoucherTitle, copy.billing.firstVoucherBody); return; }
    if (!mayLeaveDraft()) return;
    await loadVoucher(vouchers.ids[curIdx - 1], curIdx - 1);
  };

  const goNext = async () => {
    if (!mayLeaveDraft()) return;
    const next = curIdx + 1;
    if (next < vouchers.ids.length) { await loadVoucher(vouchers.ids[next], next); return; }
    const snapshot = await vouchers.refresh();
    showNew(snapshot.nextNumber, snapshot.ids.length);
  };

  const goTo = async (number: string) => {
    if (!mayLeaveDraft()) return;
    setLoading(true);
    try {
      const found = await vouchers.findByNumber(number);
      if (!found) { push("error", copy.toast.notFound, copy.billing.voucherNotFound(number)); return; }
      await loadVoucher(found.id, found.index);
    } catch {
      push("error", copy.toast.error, "Search failed");
    } finally {
      setLoading(false);
    }
  };

  /** Prints a saved bill: the one on screen, or the one a notice just named (its "Print bill"). */
  const printVoucher = async (id: string | undefined = activeId) => {
    if (!id) { push("warning", copy.billing.printVoucher, copy.billing.printNeedsSave); return; }
    const voucher = await api.getSaleVoucher(id).catch(() => null);
    if (!voucher) { push("error", copy.toast.loadFailed, "Could not load voucher"); return; }
    if (!openSaleVoucherPrintWindow(voucher)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked);
  };

  // ── lines ─────────────────────────────────────────────────────────────────
  const changePriceType = async (index: number, priceType: BillLine["priceType"]) => {
    const derived = await bill.changePriceType(index, priceType);
    if (!derived && priceType === "B_TYPE") push("warning", copy.billing.priceTypeBType, copy.billing.bTypeUnavailable);
  };

  const removeLine = async (index: number) => {
    const result = await bill.removeLine(index);
    if (!result.ok) push("error", copy.toast.deleteFailed, result.reason || copy.billing.lineDeleteFailed);
  };

  // ── delete ────────────────────────────────────────────────────────────────
  const deleteVoucher = async () => {
    if (!activeId) return;
    if (!window.confirm(copy.billing.confirmDelete(voucherNumber))) return;
    setLoading(true);
    try {
      const result = await api.deleteSaleVoucher(activeId);
      if (!result.accepted) { push("error", copy.toast.deleteFailed, result.reason ?? ""); return; }
      if (result.ambiguousDispatchEventIds && result.ambiguousDispatchEventIds.length > 0) {
        push("warning", copy.billing.voucherDeletedAmbiguousTitle, copy.billing.ambiguousDispatchWarning(result.ambiguousDispatchEventIds.length), 8000);
      } else {
        push("success", copy.toast.deleted, copy.billing.deleted(voucherNumber));
      }
      // The deleted number stays on screen so the desk sees which one went; nothing is renumbered.
      const snapshot = await vouchers.refresh();
      showNew(null, snapshot.ids.length);
    } catch (err) {
      push("error", copy.toast.error, err instanceof Error ? err.message : "Delete failed");
    } finally {
      setLoading(false);
    }
  };

  // ── save ──────────────────────────────────────────────────────────────────
  const lineInput = (line: BillLine) => ({ productVariantId: line.productVariantId, quantity: line.dznQty, unitPrice: line.pairRate, discount: line.totalDisc, priceType: line.priceType });
  /** A line not saved yet carries the screen's id for it, so adding it twice is one line. */
  const newLineInput = (line: BillLine) => ({ ...lineInput(line), ...(line.clientId ? { lineId: line.clientId } : {}) });

  /** A saved bill's notice offers to print it (owner, 26 Nov 2026: a relevant action on the island). */
  const printAction = (id: string) => ({ label: copy.noticeActions.printBill, onClick: () => void printVoucher(id) });

  const saveExisting = async (id: string): Promise<boolean> => {
    const header = await api.updateSaleVoucher(id, { bookNo: fields.bookNo, subPartyNameUrdu: fields.subPartyNameUrdu, remarks: fields.remarks });
    if (!header.accepted) { push("error", copy.toast.failed, header.reason ?? "Update failed"); return false; }
    for (const line of bill.lines) {
      const result = line.id ? await api.updateVoucherLineItem(line.id, lineInput(line)) : await api.addVoucherLineItem(id, newLineInput(line));
      if (!result.accepted) { push("error", copy.toast.failed, result.reason ?? "Update item failed"); return false; }
    }
    push("success", copy.toast.updated, copy.billing.saved(voucherNumber), undefined, printAction(id));
    return true;
  };

  const explainRefusal = (refusal: Pick<Awaited<ReturnType<typeof api.createSaleVoucher>>, "errorCode" | "reason" | "currentBalance" | "voucherAmount" | "projectedBalance" | "limit" | "available">) => {
    if (refusal.errorCode === "PARTY_BALANCE_LIMIT_EXCEEDED") {
      const money = (value?: number) => formatWholeMoney(value ?? 0);
      push("error", copy.billing.limitExceededTitle, copy.billing.limitExceededBody({ current: money(refusal.currentBalance), voucher: money(refusal.voucherAmount), projected: money(refusal.projectedBalance), limit: money(refusal.limit), available: money(refusal.available) }));
      return;
    }
    push("error", copy.toast.failed, refusal.reason ?? "Create failed");
  };

  /**
   * A bill typed by hand -- no gatepass -- saved whole in one go under this press's request id: a double click or a
   * retry is one bill and one debit. Already saved by an earlier press: said so. Saved with other details under the
   * same id: refused, keeping the form and the id -- "New" starts another bill. No answer: the same id goes again.
   */
  const createManual = async (): Promise<string | null> => {
    const requestId = request.start();
    if (requestId === null) return null;
    let saved: Awaited<ReturnType<typeof api.createManualSaleVoucher>>;
    try {
      saved = await api.createManualSaleVoucher({ requestId, partyId, ...fields, lines: bill.lines.map(lineInput) });
    } catch (error) {
      request.unanswered();
      throw error;
    }
    request.settle({ renew: saved.errorCode !== "REQUEST_CONFLICT" });
    if (!saved.accepted || !saved.id) {
      if (saved.errorCode === "REQUEST_CONFLICT") push("error", copy.requests.conflictTitle, saved.reason ?? "");
      else explainRefusal(saved);
      return null;
    }
    if (saved.outcome === "ALREADY_SAVED") push("success", copy.requests.alreadySavedTitle, copy.requests.billAlreadySaved(saved.voucherNumber ?? ""));
    else push("success", copy.toast.created, copy.billing.created(saved.voucherNumber ?? ""), undefined, printAction(saved.id));
    return saved.id;
  };

  const createNew = async (): Promise<string | null> => {
    if (!gatepassLink) return createManual();
    // A bill from a gatepass: unchanged. One live bill per gatepass is the database's own rule (migration 031).
    const created = await api.createSaleVoucher({ partyId, ...fields, projectedTotal: bill.totals.net, gatepassId: gatepassLink.id });
    if (!created.accepted) {
      if (created.errorCode === "GATEPASS_ALREADY_BILLED" && created.existingVoucherId) {
        // Someone billed it meanwhile: open that bill rather than make a second one.
        push("warning", copy.billing.alreadyBilledTitle, created.reason ?? "");
        const snapshot = await vouchers.refresh();
        await loadVoucher(created.existingVoucherId, snapshot.ids.indexOf(created.existingVoucherId));
        return null;
      }
      explainRefusal(created);
      return null;
    }
    if (!created.id) { push("error", copy.toast.failed, "No voucher ID returned"); return null; }
    for (const line of bill.lines) {
      const result = await api.addVoucherLineItem(created.id, lineInput(line));
      if (!result.accepted) { push("error", copy.toast.failed, result.reason ?? "Add item failed"); return null; }
    }
    push("success", copy.toast.created, copy.billing.created(created.voucherNumber ?? ""), undefined, printAction(created.id));
    return created.id;
  };

  /** The gatepass's generated bill, all of it at once. Nothing is saved if any of it is refused. */
  const enterBill = async (id: string): Promise<boolean> => {
    const entered = await api.enterGatepassBill(id, { bookNo: fields.bookNo, subPartyNameUrdu: fields.subPartyNameUrdu, remarks: fields.remarks, lines: bill.lines.map(lineInput) });
    if (!entered.accepted) {
      explainRefusal(entered);
      return false;
    }
    push("success", copy.toast.created, copy.billing.saved(voucherNumber), undefined, printAction(id));
    return true;
  };

  const save = async () => {
    if (!partyId) { push("error", copy.toast.required, copy.billing.partyRequired); return; }
    if (bill.lines.length === 0) { push("error", copy.billing.noLines, copy.billing.noLinesBody); return; }
    if (savingNow.current) return;
    savingNow.current = true;
    setLoading(true);
    try {
      const saveActive = billNotEntered ? enterBill : saveExisting;
      const savedId = activeId ? (await saveActive(activeId) ? activeId : null) : await createNew();
      if (!savedId) return;
      setBillsSaved((saved) => saved + 1);
      // The saved bill stays on screen, linked to its gatepass, ready to print.
      const snapshot = await vouchers.refresh();
      await loadVoucher(savedId, snapshot.ids.indexOf(savedId));
    } catch (err) {
      push("error", copy.toast.error, err instanceof Error ? err.message : "Save failed");
    } finally {
      savingNow.current = false;
      setLoading(false);
    }
  };

  const onFieldsChange = useCallback((patch: Partial<BillHeaderFields>) => setFields((prev) => ({ ...prev, ...patch })), []);

  // ─── render ───────────────────────────────────────────────────────────────
  return (
    // doc-themed: Create Gatepass's look, the card pages' (theme.css), for the next document of the flow.
    <div className="page gatepass-page gp-compose bill-page doc-themed">
      <CartonCloudOffNotice />
      <header className="gp-topbar">
        <div className="gp-topbar-main">
          <h1 className="page-title">{copy.billing.title}</h1>
          <div className="bill-topbar-no">
            <span className="gp-nav-prefix">No.</span>
            <strong data-testid="voucher-number">{voucherNumber || "—"}</strong>
            {activeId && <span className="bill-topbar-tag">{copy.billing.editing}</span>}
            {!activeId && hasBill && <span className="bill-topbar-tag">{copy.billing.newBill}</span>}
          </div>
          {gatepassLink && gatepassLink.status !== "CANCELLED" && <GatepassLinkBanner link={gatepassLink} saved={Boolean(activeId)} busy={loading} onDelete={() => void deleteVoucher()} onOpen={onOpenGatepass} />}
        </div>
        <div className="gp-topbar-actions">
          {/* The Gatepass arc plate, so the two pagers look the same (owner, 29 Dec 2026). */}
          <div className="gp-arc-nav">
            <VoucherNavigator canPrev={curIdx > 0} canNext={hasBill || curIdx < vouchers.ids.length} busy={loading} onPrev={() => void goPrev()} onNext={() => void goNext()} onGo={(number) => void goTo(number)} onScanGatepass={onOpenGatepass}
              shownNumber={voucherNumber} pill={activeId ? copy.billing.position(curIdx + 1, vouchers.ids.length) : copy.billing.newPill} />
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => void printVoucher()} disabled={loading || !activeId} data-testid="print-voucher">
            {copy.billing.printVoucher}
          </button>
        </div>
      </header>

      {gatepassLink?.status === "CANCELLED" && <GatepassLinkBanner link={gatepassLink} saved={Boolean(activeId)} busy={loading} onDelete={() => void deleteVoucher()} onOpen={onOpenGatepass} />}

      <div className="gp-workspace">
        <section className="card gp-card gp-section bill-lines-card" aria-labelledby="bill-lines-title">
          <div className="gp-section-head-row">
            <h2 className="gp-section-title" id="bill-lines-title">{copy.billing.itemsTitle} ({bill.lines.length})</h2>
          </div>
          {loading && !hasBill ? (
            <StateView kind="loading" compact />
          ) : hasBill ? (
            <>
              {bBill && !activeId ? <BBillComposer token={token ?? ""} partyId={partyId} onPartyChange={pickBParty} lines={bill.lines} onAdd={(line) => bill.load([...bill.lines, line])} disabled={loading} /> : null}
              <BillLinesTable lines={bill.lines} disabled={loading} gatepassCode={gatepassLink?.code ?? null} onFieldChange={bill.changeField} onPriceTypeChange={(index, type) => void changePriceType(index, type)} bBill={showsBBill} onRemove={(index) => void removeLine(index)} />
            </>
          ) : (
            <GatepassBillPicker busy={loading} onPick={(number) => void billGatepassNumber(number)} onMakeBBill={() => void startBBill()} />
          )}
        </section>

        <BillSummaryPanel
          party={partyFacts}
          balance={balance}
          balanceLimit={balanceLimit}
          totals={bill.totals}
          fields={fields}
          onFieldsChange={onFieldsChange}
          saved={Boolean(activeId)}
          busy={loading}
          canSave={hasBill && bill.lines.length > 0}
          onSave={() => void save()}
          // A gatepass's bill not saved yet says Make Bill, not Update Voucher (owner, 28 Dec 2026).
          noLess={showsBBill}
          saveLabel={bBill && !activeId ? copy.billing.makeBBill : gatepassLink && (billNotEntered || !activeId) ? copy.billing.makeBill : undefined}
          onDelete={() => void deleteVoucher()}
          onCancel={() => onNavigate("home")}
        />
      </div>
    </div>
  );
};
