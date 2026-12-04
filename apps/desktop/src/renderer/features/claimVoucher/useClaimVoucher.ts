import { useEffect, useMemo, useRef, useState } from "react";
import { fromPaisa, type ClaimLineKind } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { REQUEST_STORAGE_KEY, useRequestId } from "../../hooks/useRequestId";
import { useNotifications } from "../../state/NotificationsContext";
import type { ClaimVoucher } from "../../types/desktopApi";
import { toIsoDate } from "../../utils/dates";
import { checkClaimDraft, newClaimLine, type ClaimDraftLine } from "./claimDraft";

// THE CLAIM VOUCHER ON SCREEN (owner, 28 Nov 2026): a new claim being written, or a saved one opened by its number.
// A saved claim is shown as it is: it is cancelled (Delete) and made again, never edited (claimVouchers.ts).

const words = copy.claimVoucher;
const rupeesText = (paisa: number | null): string => (paisa === null ? "" : String(fromPaisa(paisa)));

/** `voucherId`: a claim to open at once (from the customer ledger). */
export const useClaimVoucher = (voucherId?: string) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const request = useRequestId(REQUEST_STORAGE_KEY.CLAIM_VOUCHER);
  const [opened, setOpened] = useState<ClaimVoucher | null>(null);
  const [partyId, setPartyId] = useState("");
  const [voucherDate, setVoucherDate] = useState(toIsoDate());
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<ClaimDraftLine[]>([newClaimLine()]);
  const [saving, setSaving] = useState(false);
  const pricesAsked = useRef(0);
  const check = useMemo(() => checkClaimDraft(partyId, lines), [partyId, lines]);

  useEffect(() => {
    if (!voucherId) return;
    let alive = true;
    void api.getClaimVoucher(voucherId).then((reply) => {
      if (alive && reply.accepted && reply.value) setOpened(reply.value);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [api, voucherId]);

  const update = (key: string, change: Partial<ClaimDraftLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));

  /** The size's rate and this customer's less, filled in when the size or the customer is chosen. Both stay editable. */
  const fillPrices = async (key: string, customer: string, articleSizeId: string) => {
    if (!articleSizeId) return;
    const asked = ++pricesAsked.current;
    const reply = await api.getClaimPrices(customer, articleSizeId);
    if (!reply.accepted || asked !== pricesAsked.current) return;
    update(key, { rate: rupeesText(reply.value.ratePaisa), less: customer ? rupeesText(reply.value.lessPaisa) : "" });
  };

  const chooseSize = (key: string, articleSizeId: string) => {
    update(key, { articleSizeId });
    void fillPrices(key, partyId, articleSizeId);
  };

  const chooseCustomer = (id: string) => {
    setPartyId(id);
    for (const line of lines) void fillPrices(line.key, id, line.articleSizeId);
  };

  const startNew = () => {
    request.renew();
    setOpened(null);
    setPartyId("");
    setVoucherDate(toIsoDate());
    setRemarks("");
    setLines([newClaimLine()]);
  };

  const open = async (voucherNumber: number) => {
    const reply = await api.getClaimVoucherByNumber(voucherNumber);
    if (!reply.accepted) { push("error", words.loadFailed, reply.reason); return; }
    if (!reply.value) { push("warning", words.notFoundTitle, words.notFound(voucherNumber)); return; }
    setOpened(reply.value);
  };

  const save = async () => {
    if (check.blocker || saving) return;
    const requestId = request.start();
    if (!requestId) return;
    setSaving(true);
    try {
      const reply = await api.createClaimVoucher({ requestId, partyId, voucherDate, remarks, items: check.items });
      request.settle({ renew: reply.accepted });
      if (!reply.accepted) { push("error", words.saveFailed, reply.reason ?? words.saveFailed); return; }
      push("success", words.savedTitle(reply.voucherNumber), words.savedBody);
      startNew();
      await open(reply.voucherNumber);
    } catch {
      request.unanswered();
      push("error", words.saveFailed, words.noAnswer);
    } finally {
      setSaving(false);
    }
  };

  const cancelOpened = async () => {
    if (!opened || !window.confirm(words.confirmCancel(opened.voucherNumber))) return;
    const reply = await api.deleteCashVoucher(opened.id);
    if (!reply.accepted) { push("error", words.cancelFailed, reply.reason ?? words.cancelFailed); return; }
    push("success", words.cancelledTitle(opened.voucherNumber), words.cancelledBody);
    startNew();
  };

  return {
    opened, partyId, voucherDate, remarks, lines, check, saving,
    setVoucherDate, setRemarks, chooseCustomer, chooseSize, update,
    /** A new line: an article and its pairs, or a claim in words (owner, 3 Dec 2026). */
    addLine: (kind?: ClaimLineKind) => setLines((current) => [...current, newClaimLine(kind)]),
    removeLine: (key: string) => setLines((current) => (current.length === 1 ? [newClaimLine()] : current.filter((line) => line.key !== key))),
    startNew, open, save, cancelOpened,
  };
};

export type ClaimVoucherScreen = ReturnType<typeof useClaimVoucher>;
