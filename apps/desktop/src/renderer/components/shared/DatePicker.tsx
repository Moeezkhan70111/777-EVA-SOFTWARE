import React, { useEffect, useId, useRef, useState } from "react";
import { useDismiss, usePopoverPlace } from "../../hooks/usePopover";
import { copy } from "../../config/copy";
import { formatDate, toIsoDate } from "../../utils/dates";
import { addDaysIso, addMonthsIso, dayNameIso, inRangeIso, isIsoDate, monthGridIso, monthTitleIso, sameMonthIso, withYearMonthIso } from "../../utils/calendar";
import { DateWheels } from "./DateWheels";

// THE ERP'S OWN DATE PICKER (owner, 19 Dec 2026: the browser's calendar "gives a cheap vibe"). A button that reads the
// date, and under it a month that opens in one short move: Monday first, today ringed, the chosen day filled. Arrows
// move a day or a week, Page Up / Page Down a month, Enter picks, Escape closes and gives the focus back. A visible
// <label> stays on the button (R18). Values are plain YYYY-MM-DD business dates (R16).
//
// FAR-AWAY MONTHS (owner, 24 Dec 2026: "the arrow buttons are too much time taking, make it something like iOS"): the
// month's title is a button. Pressed, the days give way to a month wheel and a year wheel (DateWheels.tsx); Done, the
// title again or Escape bring the days back, on the month chosen. Years run from 80 back to 10 ahead, inside min/max.

/** How far back and ahead the year wheel runs, when min and max do not say. */
const YEARS_BACK = 80;
const YEARS_AHEAD = 10;
const yearOf = (iso: string | undefined): number | null => (iso && isIsoDate(iso) ? Number(iso.slice(0, 4)) : null);

const text = copy.datePicker;

interface DatePickerProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  min?: string;
  max?: string;
  className?: string;
}

/** Keys that move the focused day, as a number of days or months. */
const MOVES: Record<string, { days?: number; months?: number }> = {
  ArrowLeft: { days: -1 }, ArrowRight: { days: 1 }, ArrowUp: { days: -7 }, ArrowDown: { days: 7 },
  PageUp: { months: -1 }, PageDown: { months: 1 },
};

export const DatePicker: React.FC<DatePickerProps> = ({ id, label, value, onChange, disabled = false, min, max, className }) => {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(value || toIsoDate());
  const [choosing, setChoosing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pop = useRef<HTMLDivElement>(null);
  const place = usePopoverPlace(open, trigger, undefined, pop);
  const close = React.useCallback(() => setOpen(false), []);
  useDismiss(open, root, close);

  useEffect(() => {
    if (open && choosing) pop.current?.querySelector<HTMLElement>(".dp-wheel")?.focus();
    else if (open) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
  }, [open, focused, choosing]);

  const thisYear = Number(toIsoDate().slice(0, 4));
  const fromYear = yearOf(min) ?? Math.min(thisYear - YEARS_BACK, Number(focused.slice(0, 4)));
  const toYear = yearOf(max) ?? Math.max(thisYear + YEARS_AHEAD, Number(focused.slice(0, 4)));

  const show = () => { setFocused(isIsoDate(value) ? value : toIsoDate()); setChoosing(false); setOpen(true); };
  const shut = () => { setOpen(false); trigger.current?.focus(); };
  const pick = (day: string) => { if (!inRangeIso(day, min, max)) return; onChange(day); shut(); };

  const onGridKey = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); if (choosing) setChoosing(false); else shut(); return; }
    if (choosing) return;
    const move = MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    setFocused((day) => (move.months ? addMonthsIso(day, move.months) : addDaysIso(day, move.days ?? 0)));
  };

  return (
    <div className={className ? `gp-field dp-field ${className}` : "gp-field dp-field"} ref={root}>
      <label htmlFor={id}>{label}</label>
      <button id={id} ref={trigger} type="button" className="form-input dp-trigger" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => (open ? shut() : show())}>
        <span className="dp-value">{value ? formatDate(value, "") : ""}</span>
        <svg className="dp-icon" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12" rx="2.5" /><path d="M3 8.5h14M7 2.75v3.5M13 2.75v3.5" /></svg>
      </button>
      {open && (
        <div className="dp-pop" ref={pop} role="dialog" aria-modal="false" aria-labelledby={titleId} style={place} onKeyDown={onGridKey}>
          <CalendarMonth focused={focused} value={value} min={min} max={max} titleId={titleId} gridRef={grid}
            onFocusDay={setFocused} onPick={pick} choosing={choosing} onChoosing={setChoosing}
            wheels={<DateWheels year={Number(focused.slice(0, 4))} month={Number(focused.slice(5, 7))} fromYear={fromYear} toYear={toYear}
              onChange={(year, month) => setFocused(withYearMonthIso(focused, year, month))} />} />
        </div>
      )}
    </div>
  );
};

interface MonthProps {
  focused: string;
  value: string;
  min?: string;
  max?: string;
  titleId: string;
  gridRef: React.RefObject<HTMLDivElement | null>;
  onFocusDay: (day: string) => void;
  onPick: (day: string) => void;
  /** The month and year wheels are showing in place of the days. */
  choosing: boolean;
  onChoosing: (choosing: boolean) => void;
  wheels: React.ReactNode;
}

/** The month itself: title with the two arrows, the week, the days, and Today. */
const CalendarMonth: React.FC<MonthProps> = ({ focused, value, min, max, titleId, gridRef, onFocusDay, onPick, choosing, onChoosing, wheels }) => {
  const today = toIsoDate();
  const title = (
    <button type="button" className={choosing ? "dp-title dp-title-btn is-open" : "dp-title dp-title-btn"} aria-expanded={choosing}
      aria-describedby={`${titleId}-hint`} onClick={() => onChoosing(!choosing)}>
      <span id={titleId} aria-live="polite">{monthTitleIso(focused)}</span>
      <svg className="dp-title-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5l5 5-5 5" /></svg>
    </button>
  );
  const hint = <span id={`${titleId}-hint`} className="sr-only">{text.chooseMonth}</span>;
  if (choosing) {
    return (
      <>
        <div className="dp-head dp-head--wheels">{title}{hint}</div>
        {wheels}
        <div className="dp-foot"><button type="button" className="dp-today" onClick={() => onChoosing(false)}>{text.done}</button></div>
      </>
    );
  }
  return (
    <>
      <div className="dp-head">
        {title}{hint}
        <span className="dp-navs">
          <button type="button" className="dp-nav" aria-label={text.previousMonth} onClick={() => onFocusDay(addMonthsIso(focused, -1))}>‹</button>
          <button type="button" className="dp-nav" aria-label={text.nextMonth} onClick={() => onFocusDay(addMonthsIso(focused, 1))}>›</button>
        </span>
      </div>
      <div className="dp-week" aria-hidden="true">{text.weekdays.map((day) => <span key={day}>{day}</span>)}</div>
      <div className="dp-days" ref={gridRef} key={focused.slice(0, 7)}>
        {monthGridIso(focused).map((day) => {
          const allowed = inRangeIso(day, min, max);
          const classes = ["dp-day", sameMonthIso(day, focused) ? "" : "is-other", day === today ? "is-today" : "", day === value ? "is-picked" : ""].filter(Boolean).join(" ");
          return (
            <button key={day} type="button" className={classes} data-day={day} disabled={!allowed} tabIndex={day === focused ? 0 : -1}
              aria-pressed={day === value} aria-label={day === today ? `${dayNameIso(day)}, ${text.todayMark}` : dayNameIso(day)}
              onClick={() => onPick(day)}>
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="dp-foot">
        <button type="button" className="dp-today" disabled={!inRangeIso(today, min, max)} onClick={() => onPick(today)}>{text.today}</button>
      </div>
    </>
  );
};
