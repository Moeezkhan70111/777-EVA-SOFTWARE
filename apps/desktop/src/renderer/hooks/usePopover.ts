import type React from "react";
import { useEffect, useLayoutEffect, useState } from "react";

// A small panel that opens under a button (the date picker's month, the date range menu): where it sits, and how it
// shuts. One implementation for both (R1).

const EDGE = 8;
const GAP = 6;

/** Where the panel goes: under its button, or above it when there is no room below; never past the window's edges. */
export const popoverPlaceFor = (box: { left: number; top: number; bottom: number }, panel: { width: number; height: number },
  view: { width: number; height: number }): { left: number; top: number } => {
  const left = Math.max(EDGE, Math.min(box.left, view.width - panel.width - EDGE));
  const roomBelow = view.height - box.bottom - GAP - EDGE;
  const roomAbove = box.top - GAP - EDGE;
  const wanted = panel.height <= roomBelow || roomBelow >= roomAbove ? box.bottom + GAP : box.top - GAP - panel.height;
  const top = Math.max(EDGE, Math.min(wanted, view.height - panel.height - EDGE));
  return { left, top };
};

/**
 * Keeps the panel by its button and wholly inside the window while it is open. The panel's real size is measured
 * (it grows when the month and year wheels show), so a tall panel is never cut off at the top or the bottom (owner,
 * 24 Dec 2026: "the calendar is being cut"). `size` is only the first guess, before the panel has been drawn.
 */
export const usePopoverPlace = (open: boolean, anchor: React.RefObject<HTMLElement | null>, size: { width: number; height: number } = { width: 304, height: 340 },
  panel?: React.RefObject<HTMLElement | null>) => {
  const [place, setPlace] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box) return;
      const drawn = panel?.current;
      const measured = drawn && drawn.offsetHeight > 0 ? { width: drawn.offsetWidth, height: drawn.offsetHeight } : size;
      setPlace(popoverPlaceFor(box, measured, { width: window.innerWidth, height: window.innerHeight }));
    };
    update();
    const observer = typeof ResizeObserver === "function" && panel?.current ? new ResizeObserver(update) : null;
    if (observer && panel?.current) observer.observe(panel.current);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, anchor, panel, size.width, size.height]);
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
