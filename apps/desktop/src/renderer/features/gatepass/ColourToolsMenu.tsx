import React, { useEffect, useId, useRef, useState } from "react";
import { AddColorControl } from "../../components/shared/AddColorControl";
import { RemoveColorControl } from "../../components/shared/RemoveColorControl";
import { RenameColorControl } from "../../components/shared/RenameColorControl";
import { copy } from "../../config/copy";

// "+ New colour", "Rename colour" and "− Remove colour" folded into one "Colours" button in the article's bar
// (owner, 26 Dec 2026: "so it does not take so much space"). A click opens a small panel under it holding the three
// controls as they are. It closes on a second click, on Escape, or on a click elsewhere. A click inside one of the
// controls' own dialogs does not count as elsewhere, so the dialog is never pulled away mid-use.

interface ColourToolsMenuProps {
  article: string;
  colours: string[];
  onChanged: () => void;
}

const insideDialog = (target: EventTarget | null): boolean => target instanceof Element && target.closest('[role="dialog"]') !== null;

export const ColourToolsMenu: React.FC<ColourToolsMenuProps> = ({ article, colours, onChanged }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (wrapRef.current?.contains(event.target as Node) || insideDialog(event.target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[role="dialog"]')) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="gp-colour-tools" ref={wrapRef}>
      <button type="button" className="gp-colour-tools-btn" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((was) => !was)}>
        {copy.gatepass.colourTools}
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div className="gp-colour-tools-panel" id={panelId} role="group" aria-label={copy.gatepass.colourTools}>
          <AddColorControl article={article} onAdded={onChanged} />
          <RenameColorControl article={article} colours={colours} onRenamed={onChanged} />
          <RemoveColorControl article={article} colours={colours} onRemoved={onChanged} />
        </div>
      ) : null}
    </div>
  );
};
