import React, { useCallback, useId, useRef, useState } from "react";
import { copy } from "../../config/copy";
import { useDismiss } from "../../hooks/usePopover";
import { useReadOnlyReasons } from "../../state/ReadOnlyContext";

// THE READ-ONLY BADGE, beside the bell on every screen (owner, 23 Dec 2026): a small lock and the words "Read only",
// in place of the bar each screen used to carry. Hover or focus shows why; a tap pins it open for a touch screen, and a
// press elsewhere or Escape closes it (docs/56: nothing important behind hover alone). Nothing at all where this
// computer may write everything the screen shows.

const text = copy.writeLease;

export const ReadOnlyBadge: React.FC = () => {
  const reasons = useReadOnlyReasons();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tipId = useId();
  const unpin = useCallback(() => setPinned(false), []);
  const open = hovered || focused || pinned;
  useDismiss(pinned, root, unpin);

  if (reasons.length === 0) return null;

  const close = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    setPinned(false);
    setFocused(false);
    setHovered(false);
  };

  return (
    <div className="ro-badge" ref={root} data-testid="read-only-badge" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button type="button" className="ro-badge-trigger" aria-label={text.readOnlyBadgeLabel} aria-expanded={open} aria-describedby={open ? tipId : undefined}
        onClick={() => setPinned((current) => !current)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onKeyDown={close}>
        <span className="ro-badge-pill">
          <svg className="ro-badge-icon" viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="8.5" rx="2" /><path d="M6.75 9V6.5a3.25 3.25 0 0 1 6.5 0V9" /></svg>
          <span>{text.readOnlyBadge}</span>
        </span>
      </button>
      {open ? (
        <div className="ro-badge-tip" role="tooltip" id={tipId}>
          <strong className="ro-badge-tip-title">{text.readOnlyTitle}</strong>
          <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
};
