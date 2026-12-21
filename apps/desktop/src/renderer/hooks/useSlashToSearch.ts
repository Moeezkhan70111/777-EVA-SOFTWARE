import { useEffect } from "react";

/** Ctrl+F (⌘F on a Mac) goes to the search from anywhere, a text field included (owner, 21 Dec 2026). */
export const isFindShortcut = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f";

/**
 * "/" anywhere but a text field goes to the search, as on most search pages (the paradox of the active user: people
 * use what they already know), and so does Ctrl+F from anywhere. Written for Pending Orders, shared when the Customer
 * Ledger needed it too (R1).
 */
export const useSlashToSearch = (input: React.RefObject<HTMLInputElement | null>) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target?.closest("input, textarea, select, [contenteditable='true']");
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
  }, [input]);
};
