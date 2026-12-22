import React, { useEffect, useRef, useState } from "react";

// A small drop-down for the actions that belong on a screen but do not deserve permanent
// space on it. Exporting and importing are done a few times a month; giving each its own
// button would put four of them on a toolbar the operator uses every hour.
//
// Shared since 24 Nov 2026: Raw Material's Export / Import, and a stored gatepass's More (Open in list, Edit), so
// that toolbar keeps one main action in view (Hick's law). Its styles keep their first name, .rm-action-menu.
//
// 16 Dec 2026 (owner: "the dropdown is amateur"): a menu that behaves like one. It opens from its button (origin-aware,
// 150 ms), the first action takes focus, ↑ ↓ Home End move, Enter chooses, Escape and Tab close it and give focus back
// to the button. An item may carry an icon; a removal is red and kept in its own group. `tone="dark"` suits a dark
// surface (the picture viewer).

export interface ActionMenuItem {
  id: string;
  label: string;
  /** One line under the label, for actions whose consequence is not obvious from the name. */
  hint?: string;
  /** A small picture before the label; decorative, the label is what is read. */
  icon?: React.ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** Removes or deletes something: shown in red, in its own group at the foot of the menu. */
  danger?: boolean;
  testId?: string;
}

export interface ActionMenuGroup {
  /** Heading over the group; empty for none (a plain menu, the groups set apart by a line). */
  label: string;
  items: ActionMenuItem[];
}

interface ActionMenuProps {
  label: string;
  groups: ActionMenuGroup[];
  /** The trigger is a round "⋯" named by `label` (the picture viewer's panel, 2 Dec 2026), not the label as text. */
  compact?: boolean;
  tone?: "light" | "dark";
  /** A picture before the label, saying what the menu is for (the ledger's Download and Old ledgers). Decorative. */
  icon?: React.ReactNode;
  /** The page's main action is filled (primary); every other menu is outlined (the default). */
  emphasis?: "primary" | "secondary";
}

const usableItems = (panel: HTMLElement | null): HTMLButtonElement[] =>
  panel ? Array.from(panel.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')) : [];

/** ↑ ↓ Home End move between the usable items, round from the last to the first. */
const moveFocus = (panel: HTMLElement | null, key: string): boolean => {
  const items = usableItems(panel);
  if (items.length === 0) return false;
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  switch (key) {
    case "ArrowDown": next = (at + 1) % items.length; break;
    case "ArrowUp": next = (at - 1 + items.length) % items.length; break;
    case "Home": next = 0; break;
    case "End": next = items.length - 1; break;
    default: return false;
  }
  items[next].focus();
  return true;
};

const MenuItem: React.FC<{ item: ActionMenuItem; onChoose: (item: ActionMenuItem) => void }> = ({ item, onChoose }) => (
  <button type="button" role="menuitem" tabIndex={-1} disabled={item.disabled} data-testid={item.testId}
    className={item.danger ? "rm-action-menu-item is-danger" : "rm-action-menu-item"} onClick={() => onChoose(item)}>
    {item.icon ? <span className="rm-action-menu-icon" aria-hidden="true">{item.icon}</span> : null}
    <span className="rm-action-menu-text">
      <span className="rm-action-menu-label">{item.label}</span>
      {item.hint ? <span className="rm-action-menu-hint">{item.hint}</span> : null}
    </span>
  </button>
);

export const ActionMenu: React.FC<ActionMenuProps> = ({ label, groups, compact = false, tone = "light", icon, emphasis = "secondary" }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = (giveFocusBack: boolean) => {
    setOpen(false);
    if (giveFocusBack) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    usableItems(panelRef.current)[0]?.focus();
    const outside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    // Escape closes the menu and nothing else: it must not also reach the app's "Escape goes back" (useRouteKeyboard,
    // on the window, after this listener on the document), which took the page away with the menu (24 Nov 2026).
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const usable = groups.filter((group) => group.items.length > 0);
  if (usable.length === 0) return null;

  const choose = (item: ActionMenuItem) => {
    close(false);
    item.onSelect();
  };
  const onPanelKey = (event: React.KeyboardEvent) => {
    if (event.key === "Tab") close(false);
    else if (moveFocus(panelRef.current, event.key)) event.preventDefault();
  };

  return (
    <div className="rm-action-menu" ref={wrapRef}>
      <button ref={triggerRef} type="button" className={compact ? "rm-action-menu-compact" : `btn btn-${emphasis}`}
        aria-label={compact ? label : undefined} title={compact ? label : undefined}
        aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((value) => !value)}>
        {compact ? <span aria-hidden="true">⋯</span> : <>{icon ? <span className="rm-action-menu-trigger-icon" aria-hidden="true">{icon}</span> : null}{label}<span className="rm-action-menu-chevron" aria-hidden="true">▾</span></>}
      </button>

      {open ? (
        <div ref={panelRef} className={tone === "dark" ? "rm-action-menu-panel is-dark" : "rm-action-menu-panel"} role="menu" aria-label={label} onKeyDown={onPanelKey}>
          {usable.map((group, index) => (
            <div key={group.label || index} className="rm-action-menu-group" role="group" aria-label={group.label || undefined}>
              {group.label ? <span className="rm-action-menu-heading">{group.label}</span> : null}
              {group.items.map((item) => <MenuItem key={item.id} item={item} onChoose={choose} />)}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};
