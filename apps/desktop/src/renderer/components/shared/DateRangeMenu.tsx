import React, { useCallback, useRef, useState } from "react";
import { copy } from "../../config/copy";
import { useDismiss, usePopoverPlace } from "../../hooks/usePopover";
import { formatDateRange, shiftIsoDate, toIsoDate } from "../../utils/dates";
import { DatePicker } from "./DatePicker";

// One button for "which days" (owner, 21 Dec 2026: the From / To / Today / … row "I don't like"): it reads the range in
// words (All dates, This month · 1 Dec – 21 Dec 2026) and opens a short menu, the usual ranges first and a custom
// From → To under them. One control where there were six (Hick); a menu people know (Jakob). Escape or a press outside
// closes it and gives the focus back. A page with its own usual ranges passes them (the ledgers: This month, Quarter,
// Year, All).

const text = copy.dateRange;
const MENU = { width: 320, height: 380 };

export interface DateRange { from: string; to: string }

export interface DateRangePreset { id: string; label: string; range: DateRange }
type Preset = DateRangePreset;

const presetsFor = (today: string): Preset[] => [
  { id: "all", label: text.all, range: { from: "", to: "" } },
  { id: "today", label: text.today, range: { from: today, to: today } },
  { id: "yesterday", label: text.yesterday, range: { from: shiftIsoDate(today, -1), to: shiftIsoDate(today, -1) } },
  { id: "week", label: text.lastWeek, range: { from: shiftIsoDate(today, -6), to: today } },
  { id: "month", label: text.thisMonth, range: { from: `${today.slice(0, 8)}01`, to: today } },
];

const same = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to;

/** The button's words: the preset's name, and the dates under it when it has dates. */
const describe = (value: DateRange, presets: Preset[]): { name: string; dates: string } => {
  const preset = presets.find((item) => same(item.range, value));
  const dates = value.from || value.to ? formatDateRange(value.from || null, value.to || null) : "";
  return { name: preset ? preset.label : text.custom, dates: preset?.id === "all" ? "" : dates };
};

interface DateRangeMenuProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** The page's own usual ranges, in place of All dates, Today, Yesterday, Last 7 days and This month. */
  presets?: readonly DateRangePreset[];
}

export const DateRangeMenu: React.FC<DateRangeMenuProps> = ({ value, onChange, presets: own }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const place = usePopoverPlace(open, trigger, MENU);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, root, close);
  const presets = own ? [...own] : presetsFor(toIsoDate());
  const shown = describe(value, presets);
  const shut = () => { setOpen(false); trigger.current?.focus(); };
  const pick = (range: DateRange) => { onChange(range); shut(); };

  return (
    <div className="drm" ref={root} onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); shut(); } }}>
      <button ref={trigger} type="button" className="drm-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? shut() : setOpen(true))}
        aria-label={`${text.label}: ${shown.name}${shown.dates ? `, ${shown.dates}` : ""}`}>
        <svg className="drm-icon" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12" rx="2.5" /><path d="M3 8.5h14M7 2.75v3.5M13 2.75v3.5" /></svg>
        <span className="drm-text"><b>{shown.name}</b>{shown.dates ? <small>{shown.dates}</small> : null}</span>
        <svg className="drm-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      {open && (
        <div className="drm-pop" role="dialog" aria-label={text.label} style={place}>
          <div className="drm-presets">
            {presets.map((preset) => (
              <button key={preset.id} type="button" className="drm-option" aria-pressed={same(preset.range, value)} onClick={() => pick(preset.range)}>
                {preset.label}<span className="drm-tick" aria-hidden="true">✓</span>
              </button>
            ))}
          </div>
          <div className="drm-custom">
            <span className="drm-custom-title">{text.custom}</span>
            <div className="drm-custom-dates">
              <DatePicker id="drm-from" label={text.from} value={value.from} max={value.to || undefined} onChange={(from) => onChange({ from, to: value.to })} />
              <DatePicker id="drm-to" label={text.to} value={value.to} min={value.from || undefined} onChange={(to) => onChange({ from: value.from, to })} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
