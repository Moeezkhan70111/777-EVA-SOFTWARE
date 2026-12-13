import { useCallback, useEffect, useState } from "react";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { DesktopApi } from "../../types/desktopApi";
import { toIsoDate } from "../../utils/dates";
import { BILL_TARGET, draftFromBill, draftFromSource, pricesOf, type BillDraft, type BillHeaderField, type SupplierBillTarget } from "./supplierBillDraft";
import { billSourceOf, purchaseBillOf } from "./supplierBillReplies";

// ONE SUPPLIER BILL being priced: a delivery not billed yet (Save makes the bill) or a bill already made (Save changes
// its prices and header). A delivery that was billed meanwhile opens as its bill, so it is never billed twice.

const words = copy.supplierBill;
type Phase = "loading" | "error" | "missing" | "ready";
type Loaded = { phase: Phase; draft: BillDraft | null };

const openBill = async (api: DesktopApi, billId: string): Promise<Loaded> => {
  const bill = purchaseBillOf(await api.getPurchaseVoucher(billId));
  if (bill === undefined) return { phase: "error", draft: null };
  if (bill === null) return { phase: "missing", draft: null };
  const source = bill.sourceKind && bill.sourceId ? billSourceOf(await api.getSupplierBillSource(bill.sourceKind, bill.sourceId)) : null;
  return { phase: "ready", draft: draftFromBill(bill, source ?? null) };
};

const openTarget = async (api: DesktopApi, target: SupplierBillTarget): Promise<Loaded> => {
  if (target.kind === BILL_TARGET) return openBill(api, target.id);
  const source = billSourceOf(await api.getSupplierBillSource(target.kind, target.id));
  if (source === undefined) return { phase: "error", draft: null };
  if (source === null) return { phase: "missing", draft: null };
  if (source.billId) return openBill(api, source.billId);
  return { phase: "ready", draft: draftFromSource(source, toIsoDate()) };
};

export interface SupplierBillScreen {
  phase: Phase;
  draft: BillDraft | null;
  saving: boolean;
  problem: string | null;
  reload: () => void;
  setField: (field: BillHeaderField, value: string) => void;
  setPrice: (key: string, price: string) => void;
  save: () => Promise<void>;
  remove: () => Promise<string | null>;
}

const replyReason = (reply: { accepted: boolean; reason?: string }): string => reply.reason || words.saveFailed;

export const useSupplierBill = (target: SupplierBillTarget, onDone: () => void): SupplierBillScreen => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading", draft: null });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const reload = useCallback(() => {
    setLoaded({ phase: "loading", draft: null });
    openTarget(api, target).then(setLoaded, () => setLoaded({ phase: "error", draft: null }));
  }, [api, target]);

  useEffect(reload, [reload]);

  const edit = (change: (draft: BillDraft) => BillDraft) => {
    setProblem(null);
    setLoaded((current) => (current.draft ? { ...current, draft: change(current.draft) } : current));
  };
  const setField = (field: BillHeaderField, value: string) => edit((draft) => ({ ...draft, [field]: value }));
  const setPrice = (key: string, price: string) =>
    edit((draft) => ({ ...draft, lines: draft.lines.map((line) => (line.key === key ? { ...line, price } : line)) }));

  const send = async (draft: BillDraft, prices: Record<string, number>): Promise<{ accepted: boolean; reason?: string; voucherNumber?: string }> => {
    const header = { prices, voucherDate: draft.voucherDate, bookNo: draft.bookNo, referenceNo: draft.referenceNo, remarks: draft.remarks };
    if (draft.bill) {
      const reply = await api.repriceSupplierBill(draft.bill.id, header);
      return reply.accepted ? { accepted: true, voucherNumber: draft.bill.voucherNumber } : reply;
    }
    if (!draft.source) return { accepted: false, reason: words.saveFailed };
    return api.createSupplierBill({ kind: draft.source.kind, sourceId: draft.source.id, ...header });
  };

  const save = async () => {
    const draft = loaded.draft;
    if (!draft || saving) return;
    const priced = pricesOf(draft.lines);
    if (!priced.ok) { setProblem(priced.reason); return; }
    setSaving(true);
    try {
      const reply = await send(draft, priced.prices);
      if (!reply.accepted) { setProblem(replyReason(reply)); return; }
      push("success", words.savedTitle(reply.voucherNumber ?? ""), words.savedBody(draft.partyName));
      onDone();
    } catch (error) {
      setProblem(leaseRefusalText(error) ?? words.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (): Promise<string | null> => {
    const bill = loaded.draft?.bill;
    if (!bill) return null;
    try {
      const reply = await api.deletePurchaseVoucher(bill.id);
      if (!reply.accepted) return reply.reason || words.deleteFailed;
      push("warning", words.deletedTitle(bill.voucherNumber));
      onDone();
      return null;
    } catch (error) {
      return leaseRefusalText(error) ?? words.deleteFailed;
    }
  };

  return { phase: loaded.phase, draft: loaded.draft, saving, problem, reload, setField, setPrice, save, remove };
};
