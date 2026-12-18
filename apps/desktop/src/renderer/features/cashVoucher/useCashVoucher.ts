import { useEffect, useMemo, useRef, useState } from "react";
import { LEASE_DOMAIN } from "@erp/domain";
import { copy } from "../../config/copy";
import { useHeldLease } from "../sync/useHeldLease";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { REQUEST_STORAGE_KEY, useLeftoverRequest, useRequestId } from "../../hooks/useRequestId";
import { useNotifications } from "../../state/NotificationsContext";
import type { CashVoucher, Party } from "../../types/desktopApi";
import { toIsoDate } from "../../utils/dates";
import { printCashVoucher } from "../../utils/cashVoucherPrint";
import { draftProblem, emptyLine, isStarted, linesOf, linesToSave, totalsOf, type VoucherLine } from "./cashVoucherDraft";

// THE CASH VOUCHER ON SCREEN (30 Nov 2026 redesign): the voucher being written or one opened by its number, and what
// can be done with it. The business rules are the main process's (ipc/cash.ts, cash.ts); this keeps the old page's
// behaviour whole: one press of Save is one payment (migration 105: one request id, kept across a lost answer), an
// opened voucher is updated in place, Delete asks first, and each line's party shows its balance.
// A computer that does not write cash vouchers (no ACCOUNTS lease) opens on the newest voucher, not on a new one under
// its own number range (owner, 18 Dec 2026: PC1 opened on 200051 while PC4's latest was 300080).

const words = copy.cashVoucher;

export const useCashVoucher = (voucherId?: string) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const request = useRequestId(REQUEST_STORAGE_KEY.CASH_VOUCHER);
  useLeftoverRequest(REQUEST_STORAGE_KEY.CASH_VOUCHER, (id) => api.findCashVoucherByRequest(id), (label) =>
    push("warning", copy.requests.lastSaveTitle, copy.requests.lastSaveBody(label)));
  const savingNow = useRef(false);
  const accounts = useHeldLease(LEASE_DOMAIN.ACCOUNTS);
  const started = useRef(false);
  /** Bumped by every open or new voucher: a late answer for an earlier one is dropped. */
  const shown = useRef(0);

  const [parties, setParties] = useState<Party[] | null>(null);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [voucherNumber, setVoucherNumber] = useState(0);
  const [currentId, setCurrentId] = useState<string | undefined>(voucherId);
  const [voucherDate, setVoucherDate] = useState(toIsoDate());
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<VoucherLine[]>([emptyLine()]);
  const [loading, setLoading] = useState(Boolean(voucherId));
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  /** Something typed since the voucher was opened or saved: printing waits for Save. */
  const [dirty, setDirty] = useState(false);
  const totals = useMemo(() => totalsOf(lines), [lines]);
  const problem = useMemo(() => draftProblem(voucherDate, lines), [voucherDate, lines]);
  /** Nothing typed in any line yet: a new voucher, not a faulty one. */
  const blank = useMemo(() => !lines.some(isStarted), [lines]);

  const balanceOf = async (partyId: string) => {
    if (!partyId) return;
    const balance = await api.getCurrentPartyBalance(partyId).catch(() => null);
    if (balance !== null) setBalances((current) => ({ ...current, [partyId]: balance }));
  };

  const apply = (voucher: CashVoucher) => {
    shown.current += 1;
    setCurrentId(voucher.id);
    setVoucherNumber(voucher.voucherNumber);
    setVoucherDate(voucher.voucherDate);
    setRemarks(voucher.description);
    const opened = linesOf(voucher);
    setLines(opened);
    setDirty(false);
    for (const partyId of new Set(opened.map((line) => line.partyId))) void balanceOf(partyId);
  };

  const startNew = async () => {
    request.renew();
    setCurrentId(undefined);
    setVoucherDate(toIsoDate());
    setRemarks("");
    setLines([emptyLine()]);
    setDirty(false);
    const mine = ++shown.current;
    const next = await api.getNextCashVoucherNumber().catch(() => 0);
    if (shown.current === mine) setVoucherNumber(next);
  };

  const open = async (load: () => Promise<CashVoucher | null>, missing: string) => {
    setLoading(true);
    try {
      const voucher = await load();
      if (voucher) apply(voucher);
      else push("info", copy.toast.notFound, missing);
    } catch {
      push("error", copy.toast.error, words.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void api.listParties({ status: "ACTIVE", pageSize: 1000 }).then((result) => setParties(result.rows), () => {
      setParties([]);
      push("error", copy.toast.error, words.partiesFailed);
    });
    if (voucherId) void open(() => api.getCashVoucher(voucherId), words.notFound);
    else void startNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherId]);

  // Once the lease is known: off the accounts computer, an untouched new voucher gives way to the newest one.
  useEffect(() => {
    if (voucherId || accounts.loading || started.current) return;
    started.current = true;
    if (!accounts.held && !currentId && blank) void openNewest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherId, accounts.loading, accounts.held]);

  /** The highest-numbered voucher (any computer's); a new one when there is none yet. */
  const openNewest = async () => {
    const newest = await api.listCashVouchers({ page: 1, pageSize: 1 }).then((result) => result.rows[0] ?? null, () => null);
    if (newest) await open(() => api.getCashVoucher(newest.id), words.notFound);
    else await startNew();
  };

  const openNumber = (number: number) => {
    if (number >= 1) void open(() => api.getCashVoucherByNumber(number), words.noSuchNumber(number));
  };

  /** A new voucher, under this press's request id (migration 105): said once, a conflict refused in words. */
  const create = async (input: Record<string, unknown>) => {
    const requestId = request.start();
    if (requestId === null) return;
    let result: Awaited<ReturnType<typeof api.createCashVoucher>>;
    try {
      result = await api.createCashVoucher({ requestId, ...input });
    } catch (error) {
      request.unanswered();
      throw error;
    }
    if (result.accepted) {
      request.settle({ renew: true });
      if (result.outcome === "ALREADY_SAVED") push("success", copy.requests.alreadySavedTitle, copy.requests.cashAlreadySaved(result.voucherNumber));
      else push("success", copy.toast.saved, words.created(result.voucherNumber));
      setCurrentId(result.voucherId);
      setVoucherNumber(Number(result.voucherNumber));
      setDirty(false);
      return;
    }
    if (result.errorCode === "REQUEST_CONFLICT") {
      request.settle({ renew: false });
      push("error", copy.requests.conflictTitle, result.reason);
      return;
    }
    request.settle({ renew: true });
    push("error", copy.toast.failed, result.reason ?? words.saveFailed);
  };

  const save = async () => {
    if (problem) { push("error", copy.toast.validation, problem); return; }
    if (savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    const saved = linesToSave(lines);
    const first = saved[0];
    const input = { partyId: first.partyId, voucherDate, modeOfTransfer: first.modeOfTransfer, description: remarks.trim(), receiptAmount: first.receiptAmount, paymentAmount: first.paymentAmount, lines: saved };
    try {
      if (currentId) {
        const result = await api.updateCashVoucher(currentId, input);
        if (result.accepted) { push("success", copy.toast.updated, words.updated(voucherNumber)); setDirty(false); }
        else push("error", copy.toast.failed, result.reason ?? words.saveFailed);
      } else {
        await create(input);
      }
    } catch {
      push("error", copy.toast.error, words.saveFailed);
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!currentId || !window.confirm(words.confirmDelete(voucherNumber))) return;
    const result = await api.deleteCashVoucher(currentId).catch(() => ({ accepted: false, reason: words.deleteFailed }));
    if (!result.accepted) { push("error", copy.toast.failed, result.reason ?? words.deleteFailed); return; }
    push("success", copy.toast.deleted, words.deleted(voucherNumber));
    await startNew();
  };

  /** Prints the voucher as saved, with the party names and balances the paper shows. */
  const print = async () => {
    if (!currentId || printing) return;
    setPrinting(true);
    try {
      const voucher = await api.getCashVoucher(currentId).catch(() => null);
      if (!voucher) { push("error", copy.toast.error, words.loadFailed); return; }
      const result = await printCashVoucher(voucher);
      if (result.printed) push("success", words.print, words.printSent(voucher.voucherNumber));
      else push("error", copy.toast.error, words.printFailed(result.reason));
    } finally {
      setPrinting(false);
    }
  };

  const edit = (change: () => void) => { change(); setDirty(true); };

  return {
    parties, balances, voucherNumber, currentId, voucherDate, remarks, lines, loading, saving, printing, dirty, totals, problem, blank,
    setVoucherDate: (value: string) => edit(() => setVoucherDate(value)),
    setRemarks: (value: string) => edit(() => setRemarks(value)),
    updateLine: (id: string, change: Partial<VoucherLine>) => edit(() => setLines((current) => current.map((line) => (line.id === id ? { ...line, ...change } : line)))),
    chooseParty: (id: string, partyId: string) => {
      const party = parties?.find((item) => item.id === partyId);
      edit(() => setLines((current) => current.map((line) => (line.id === id ? { ...line, partyId, partyName: party?.partyName ?? "" } : line))));
      void balanceOf(partyId);
    },
    addLine: () => edit(() => setLines((current) => [...current, emptyLine()])),
    removeLine: (id: string) => edit(() => setLines((current) => (current.length === 1 ? [emptyLine()] : current.filter((line) => line.id !== id)))),
    openNumber, startNew, save, remove, print,
  };
};

export type CashVoucherScreen = ReturnType<typeof useCashVoucher>;
