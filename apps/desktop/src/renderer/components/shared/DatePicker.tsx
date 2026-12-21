import React, { useEffect, useId, useRef, useState } from "react";
import { useDismiss, usePopoverPlace } from "../../hooks/usePopover";
import { copy } from "../../config/copy";
import { formatDate, toIsoDate } from "../../utils/dates";
import { addDaysIso, addMonthsIso, dayNameIso, inRangeIso, isIsoDate, monthGridIso, monthTitleIso, sameMonthIso } from "../../utils/calendar";

// THE ERP'S OWN DATE PICKER (owner, 19 Dec 2026: the browser's calendar "gives a cheap vibe"). A button that reads the
// date, and under it a month that opens in one short move: Monday first, today ringed, the chosen day filled. Arrows
// move a day or a week, Page Up / Page Down a month, Enter picks, Escape closes and gives the focus back. A visible
// <label> stays on the button (R18). Values are plain YYYY-MM-DD business dates (R16).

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
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const place = usePopoverPlace(open, trigger);
  const close = React.useCallback(() => setOpen(false), []);
  useDismiss(open, root, close);

  useEffect(() => {
    if (open) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
  }, [open, focused]);

  const show = () => { setFocused(isIsoDate(value) ? value : toIsoDate()); setOpen(true); };
  const shut = () => { setOpen(false); trigger.current?.focus(); };
  const pick = (day: string) => { if (!inRangeIso(day, min, max)) return; onChange(day); shut(); };

  const onGridKey = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); shut(); return; }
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
        <div className="dp-pop" role="dialog" aria-modal="false" aria-labelledby={titleId} style={place} onKeyDown={onGridKey}>
          <CalendarMonth focused={focused} value={value} min={min} max={max} titleId={titleId} gridRef={grid}
            onFocusDay={setFocused} onPick={pick} />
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
}

/** The month itself: title with the two arrows, the week, the days, and Today. */
const CalendarMonth: React.FC<MonthProps> = ({ focused, value, min, max, titleId, gridRef, onFocusDay, onPick }) => {
  const today = toIsoDate();
  return (
    <>
      <div className="dp-head">
        <button type="button" className="dp-nav" aria-label={text.previousMonth} onClick={() => onFocusDay(addMonthsIso(focused, -1))}>‹</button>
        <strong id={titleId} className="dp-title" aria-live="polite">{monthTitleIso(focused)}</strong>
        <button type="button" className="dp-nav" aria-label={text.nextMonth} onClick={() => onFocusDay(addMonthsIso(focused, 1))}>›</button>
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
