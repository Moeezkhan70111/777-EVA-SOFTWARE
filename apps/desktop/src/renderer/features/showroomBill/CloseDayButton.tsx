import React, { useEffect, useState } from "react";
import { fromPaisa } from "@erp/domain";
import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { toIsoDate } from "../../utils/dates";
import type { ShowroomDay } from "./showroomBillReply";
import { useShowroomWrites } from "./useShowroomBills";

// The day's closing, as a button that says where today stands (owner, 21 Dec 2026: "redesign close day button",
// "finish the close day button"). Open: "Close day", and the cash today's payments brought in, what the drawer should
// hold. Closed: "Day closed", green, what was counted and whether it was short, exact or over, so nobody closes twice.
// A factory computer only reads the closings. Read again whenever the dialog shuts (refreshKey).

const text = copy.showroomDayClose.button;
const rs = (paisa: number) => `Rs. ${formatWholeMoney(fromPaisa(Math.abs(paisa)))}`;

type Today = { kind: "loading" } | { kind: "failed" } | { kind: "read"; day: ShowroomDay };

const useToday = (refreshKey: number): Today => {
  const writes = useShowroomWrites();
  const [today, setToday] = useState<Today>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    void writes.getDay(toIsoDate()).then((read) => { if (live) setToday(read.ok ? { kind: "read", day: read.value } : { kind: "failed" }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when asked
  }, [refreshKey]);
  return today;
};

/** Under the name: what the drawer should hold, or what was counted and how it came out. */
const lineOf = (today: Today): { line: string; short: boolean } => {
  if (today.kind === "loading") return { line: text.checking, short: false };
  if (today.kind === "failed") return { line: text.notRead, short: false };
  const closing = today.day.closing;
  if (!closing) return { line: text.cashToday(rs(today.day.salesCashPaisa)), short: false };
  const diff = closing.differencePaisa;
  const result = diff === 0 ? text.exact : diff < 0 ? text.short(rs(diff)) : text.over(rs(diff));
  return { line: `${text.counted(rs(closing.countedCashPaisa))} · ${result}`, short: diff < 0 };
};

const MoonIcon = () => <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M13.5 13.6A6.5 6.5 0 0 1 7.1 3.1a7 7 0 1 0 9.8 8.7 6.5 6.5 0 0 1-3.4 1.8z" /></svg>;
const TickIcon = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 10.5 3.2 3.2L15 6.8" /></svg>;
const BookIcon = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M4 4.5h9a3 3 0 0 1 3 3v8H7a3 3 0 0 1-3-3zM7.5 8h5M7.5 11h5" /></svg>;

export const CloseDayButton: React.FC<{ readOnly: boolean; refreshKey: number; onOpen: () => void }> = ({ readOnly, refreshKey, onOpen }) => {
  const today = useToday(refreshKey);
  const closed = today.kind === "read" && today.day.closing !== null;
  const label = readOnly ? text.factory : closed ? text.closed : text.close;
  const { line, short } = lineOf(today);
  const classes = ["sr-close-day", closed ? "is-closed" : "", readOnly ? "is-read" : "", today.kind === "loading" ? "is-loading" : ""].filter(Boolean).join(" ");
  return (
    <button type="button" className={classes} onClick={onOpen} aria-busy={today.kind === "loading" || undefined}>
      <span className="sr-close-day-icon">{readOnly ? <BookIcon /> : closed ? <TickIcon /> : <MoonIcon />}</span>
      <span className="sr-close-day-text"><b>{label}</b><small className={short ? "is-short" : undefined}>{line}</small></span>
    </button>
  );
};
