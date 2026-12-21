import type React from "react";
import { useEffect, useLayoutEffect, useState } from "react";

// A small panel that opens under a button (the date picker's month, the date range menu): where it sits, and how it
// shuts. One implementation for both (R1).

/** Keeps the panel under its button and inside the window (above it when there is no room below), while it is open. */
export const usePopoverPlace = (open: boolean, anchor: React.RefObject<HTMLElement | null>, size: { width: number; height: number } = { width: 304, height: 340 }) => {
  const [place, setPlace] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box) return;
      const left = Math.max(8, Math.min(box.left, window.innerWidth - size.width - 8));
      const below = box.bottom + 6 + size.height < window.innerHeight;
      setPlace(below ? { left, top: box.bottom + 6 } : { left, bottom: window.innerHeight - box.top + 6 });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [open, anchor, size.width, size.height]);
  return place;
};

/** Closes on a press outside the panel and its button (root holds both). */
export const useDismiss = (open: boolean, root: React.RefObject<HTMLElement | null>, close: () => void) => {
  useEffect(() => {
    if (!open) return undefined;
    const onPress = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [open, root, close]);
};
