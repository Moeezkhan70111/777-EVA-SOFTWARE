import { useEffect } from "react";

/** Ctrl+F (⌘F on a Mac) goes to the search from anywhere, a text field included (owner, 21 Dec 2026). */
export const isFindShortcut = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f";

/**
 * "/" anywhere but a text field goes to the search, as on most search pages (the paradox of the active user: people
 * use what they already know), and so does Ctrl+F from anywhere. Written for Pending Orders, shared when the Customer
 * Ledger needed it too (R1).
 */
export const useSlashToSearch = (input: React.RefObject<HTMLInputElement | null>, options: { fromNumberFields?: boolean } = {}) => {
  const { fromNumberFields = false } = options;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      // A number box (dozens, rate) has no use for "/": where asked, "/" leaves it too (B bill, owner 29 Dec 2026).
      const inNumberBox = fromNumberFields && target instanceof HTMLInputElement && (target.inputMode === "decimal" || target.inputMode === "numeric");
      const typing = !inNumberBox && target?.closest("input, textarea, select, [contenteditable='true']");
      const slash = event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (!slash && !isFindShortcut(event)) return;
      const box = input.current;
      if (!box) return;
      event.preventDefault();
      box.focus();
      box.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [input, fromNumberFields]);
};
