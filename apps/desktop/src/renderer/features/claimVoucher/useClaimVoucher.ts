import { useEffect, useMemo, useRef, useState } from "react";
import { fromPaisa, type ClaimLineKind } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { REQUEST_STORAGE_KEY, useRequestId } from "../../hooks/useRequestId";
import { useNotifications } from "../../state/NotificationsContext";
import type { ClaimVoucher } from "../../types/desktopApi";
import { toIsoDate } from "../../utils/dates";
import { printClaimVoucher } from "../../utils/claimVoucherPrint";
import { CLAIM_STEP, checkClaimDraft, draftLinesOf, newClaimLine, type ClaimDraftLine, type ClaimStep } from "./claimDraft";

// THE CLAIM VOUCHER ON SCREEN (owner, 28 Nov 2026): a new claim being written, a saved one opened by its number, or
// (owner, 9 Dec 2026) a saved one being edited under its own number. Each line names its customer; the header's
// customer is the one new lines start with, so a one-customer claim is written as before.

const words = copy.claimVoucher;
const rupeesText = (paisa: number | null): string => (paisa === null ? "" : String(fromPaisa(paisa)));

/** The claim being edited: its id and number. Null while a new claim is written. */
export interface EditingClaim {
  readonly id: string;
  readonly voucherNumber: number;
}

/** `voucherId`: a claim to open at once (from the customer ledger or the Claim Vouchers list). */
export const useClaimVoucher = (voucherId?: string) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const request = useRequestId(REQUEST_STORAGE_KEY.CLAIM_VOUCHER);
  const [opened, setOpened] = useState<ClaimVoucher | null>(null);
  const [editing, setEditing] = useState<EditingClaim | null>(null);
  const [partyId, setPartyId] = useState("");
  const [voucherDate, setVoucherDate] = useState(toIsoDate());
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<ClaimDraftLine[]>([newClaimLine()]);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const pricesAsked = useRef(new Map<string, number>());
  const check = useMemo(() => checkClaimDraft(lines), [lines]);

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

  /** The size's rate and the line's customer's less, filled in when either is chosen. Both stay editable. */
  const fillPrices = async (key: string, customer: string, articleSizeId: string) => {
    if (!articleSizeId) return;
    const asked = (pricesAsked.current.get(key) ?? 0) + 1;
    pricesAsked.current.set(key, asked);
    const reply = await api.getClaimPrices(customer, articleSizeId);
    if (!reply.accepted || asked !== pricesAsked.current.get(key)) return;
    update(key, { rate: rupeesText(reply.value.ratePaisa), less: customer ? rupeesText(reply.value.lessPaisa) : "" });
  };

  const chooseSize = (key: string, articleSizeId: string) => {
    const line = lines.find((each) => each.key === key);
    update(key, { articleSizeId });
    void fillPrices(key, line?.partyId ?? "", articleSizeId);
  };

  /** One line's customer: its less is read again for that customer. */
  const chooseLineCustomer = (key: string, id: string) => {
    const line = lines.find((each) => each.key === key);
    update(key, { partyId: id });
    if (line) void fillPrices(key, id, line.articleSizeId);
  };

  /** The header's customer: every line still on the old one (or on none) moves to it, and new lines start with it. */
  const chooseCustomer = (id: string) => {
    const previous = partyId;
    setPartyId(id);
    for (const line of lines) {
      if (line.partyId && line.partyId !== previous) continue;
      update(line.key, { partyId: id });
      void fillPrices(line.key, id, line.articleSizeId);
    }
  };

  const fill = (claim: ClaimVoucher | null) => {
    setPartyId(claim?.partyId ?? "");
    setVoucherDate(claim?.voucherDate ?? toIsoDate());
    setRemarks(claim?.remarks ?? "");
    setLines(claim ? draftLinesOf(claim) : [newClaimLine()]);
  };

  const startNew = () => {
    request.renew();
    setOpened(null);
    setEditing(null);
    fill(null);
  };

  const open = async (voucherNumber: number) => {
    const reply = await api.getClaimVoucherByNumber(voucherNumber);
    if (!reply.accepted) { push("error", words.loadFailed, reply.reason); return; }
    if (!reply.value) { push("warning", words.notFoundTitle, words.notFound(voucherNumber)); return; }
    setEditing(null);
    setOpened(reply.value);
  };

  /** Something typed would be lost by moving to another claim: an edit, or a new claim begun. */
  const canStep = !saving && !editing && (Boolean(opened) || !check.started);

  /** Previous / Next: the nearest claim that way, past any cash voucher between (owner, 9 Dec 2026). */
  const step = async (direction: ClaimStep) => {
    if (!canStep) { push("warning", words.stepAfterSave); return; }
    const reply = await api.getClaimVoucherBeside(opened?.voucherNumber ?? null, direction);
    if (!reply.accepted) { push("error", words.loadFailed, reply.reason); return; }
    if (!reply.value) { push("info", direction === CLAIM_STEP.PREVIOUS ? words.noneBefore : words.noneAfter); return; }
    setOpened(reply.value);
  };

  /** The opened claim, back in the form to be changed under its own number. */
  const editOpened = () => {
    if (!opened) return;
    setEditing({ id: opened.id, voucherNumber: opened.voucherNumber });
    fill(opened);
    setOpened(null);
  };

  /** Leaves the edit unsaved and shows the claim as it is. */
  const stopEditing = () => {
    const number = editing?.voucherNumber;
    if (number === undefined) return;
    fill(null);
    void open(number);
  };

  const saveEdit = async (claim: EditingClaim) => {
    const reply = await api.updateClaimVoucher({ id: claim.id, partyId, voucherDate, remarks, items: check.items });
    if (!reply.accepted) { push("error", words.updateFailed, reply.reason ?? words.updateFailed); return; }
    push("success", words.updatedTitle(reply.voucherNumber), words.updatedBody);
    fill(null);
    await open(reply.voucherNumber);
  };

  const saveNew = async () => {
    const requestId = request.start();
    if (!requestId) return;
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
    }
  };

  const save = async () => {
    if (check.blocker || saving) return;
    setSaving(true);
    try {
      if (editing) await saveEdit(editing);
      else await saveNew();
    } catch {
      push("error", words.updateFailed, words.noAnswerEdit);
    } finally {
      setSaving(false);
    }
  };

  /** Cancels the opened claim, once the dialog is confirmed: why it was refused, or null when done. */
  const cancelOpened = async (): Promise<string | null> => {
    if (!opened) return null;
    const reply = await api.deleteCashVoucher(opened.id).catch(() => ({ accepted: false, reason: words.cancelFailed }));
    if (!reply.accepted) return reply.reason ?? words.cancelFailed;
    push("success", words.cancelledTitle(opened.voucherNumber), words.cancelledBody);
    startNew();
    return null;
  };

  /** The opened claim, straight to the default printer, A5 portrait (owner, 18 Dec 2026). */
  const print = async () => {
    if (!opened || printing) return;
    setPrinting(true);
    try {
      const result = await printClaimVoucher(opened);
      if (result.printed) push("success", words.print, words.printSent(opened.voucherNumber));
      else push("error", words.print, words.printFailed(result.reason));
    } finally {
      setPrinting(false);
    }
  };

  return {
    opened, editing, partyId, voucherDate, remarks, lines, check, saving, printing, print,
    setVoucherDate, setRemarks, chooseCustomer, chooseLineCustomer, chooseSize, update,
    /** A new line, for the header's customer: an article and its pairs, or a claim in words (owner, 3 Dec 2026). */
    addLine: (kind?: ClaimLineKind) => setLines((current) => [...current, newClaimLine(kind, partyId)]),
    removeLine: (key: string) => setLines((current) => (current.length === 1 ? [newClaimLine(undefined, partyId)] : current.filter((line) => line.key !== key))),
    startNew, open, save, cancelOpened, editOpened, stopEditing, step, canStep,
  };
};

export type ClaimVoucherScreen = ReturnType<typeof useClaimVoucher>;
