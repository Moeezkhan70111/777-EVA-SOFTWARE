import React, { useEffect, useId, useRef } from "react";
import { copy } from "../../config/copy";

// THE MONTH AND YEAR WHEELS of the date picker (owner, 24 Dec 2026: "if anyone wants to choose previous years the arrow
// buttons are too much time taking, make it something like iOS"). Pressing the month's title swaps the days for two
// wheels, as iOS does: months on the left, years on the right, the chosen one in the band across the middle. Scroll a
// wheel and the row that settles in the band is chosen; a click on a row brings it there. Up / Down move a row, Page Up /
// Page Down five, Home / End to the ends. Each wheel is a listbox (R18), the chosen row its selected option.

const text = copy.datePicker;
/** One row's height, in px: kept with .dp-wheel-row in theme.css. */
const ROW = 36;
/** How long a wheel stays still before the row in the band counts as chosen. */
const SETTLE_MS = 90;
const PAGE = 5;

interface WheelItem {
  value: number;
  label: string;
}

interface WheelProps {
  label: string;
  items: readonly WheelItem[];
  selected: number;
  onSelect: (value: number) => void;
}

const STEPS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -PAGE, PageDown: PAGE };

const Wheel: React.FC<WheelProps> = ({ label, items, selected, onSelect }) => {
  const list = useRef<HTMLDivElement>(null);
  const rowId = useId();
  const settle = useRef<number | undefined>(undefined);
  const index = Math.max(0, items.findIndex((item) => item.value === selected));

  // The chosen row is brought into the band: at once when the wheels open, smoothly after that.
  const first = useRef(true);
  useEffect(() => {
    const wheel = list.current;
    if (!wheel || Math.round(wheel.scrollTop / ROW) === index) return;
    if (first.current) wheel.scrollTop = index * ROW;
    else wheel.scrollTo?.({ top: index * ROW, behavior: "smooth" });
    first.current = false;
  }, [index]);
  useEffect(() => { first.current = false; return () => window.clearTimeout(settle.current); }, []);

  const onScroll = () => {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const wheel = list.current;
      if (!wheel) return;
      const settled = items[Math.min(items.length - 1, Math.max(0, Math.round(wheel.scrollTop / ROW)))];
      if (settled && settled.value !== selected) onSelect(settled.value);
    }, SETTLE_MS);
  };

  const onKey = (event: React.KeyboardEvent) => {
    const step = STEPS[event.key];
    const to = step !== undefined ? index + step : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    const item = items[Math.min(items.length - 1, Math.max(0, to))];
    if (item) onSelect(item.value);
  };

  return (
    <div className="dp-wheel" ref={list} role="listbox" aria-label={label} tabIndex={0} onScroll={onScroll} onKeyDown={onKey}
      aria-activedescendant={`${rowId}-${selected}`}>
      {items.map((item) => (
        <div key={item.value} id={`${rowId}-${item.value}`} role="option" aria-selected={item.value === selected}
          className={item.value === selected ? "dp-wheel-row is-chosen" : "dp-wheel-row"} onClick={() => onSelect(item.value)}>
          {item.label}
        </div>
      ))}
    </div>
  );
};

const MONTHS: readonly WheelItem[] = text.months.map((name, month) => ({ value: month + 1, label: name }));

/** Years from `from` to `to`, oldest at the top as on iOS. */
const yearsBetween = (from: number, to: number): WheelItem[] =>
  Array.from({ length: to - from + 1 }, (_, offset) => ({ value: from + offset, label: String(from + offset) }));

interface DateWheelsProps {
  year: number;
  month: number;
  fromYear: number;
  toYear: number;
  onChange: (year: number, month: number) => void;
}

export const DateWheels: React.FC<DateWheelsProps> = ({ year, month, fromYear, toYear, onChange }) => (
  <div className="dp-wheels">
    <span className="dp-wheel-band" aria-hidden="true" />
    <Wheel label={text.monthWheel} items={MONTHS} selected={month} onSelect={(next) => onChange(year, next)} />
    <Wheel label={text.yearWheel} items={yearsBetween(fromYear, toYear)} selected={year} onSelect={(next) => onChange(next, month)} />
  </div>
);
