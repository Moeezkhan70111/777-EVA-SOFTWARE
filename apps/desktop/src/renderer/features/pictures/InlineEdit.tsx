import React, { useState } from "react";

// One value of a picture changed in place, in the viewer's bar: a button showing it, then a box and Save. Used for the
// name and for the article (R1: one way to edit a value in the viewer). Escape and Enter stay in the box.

interface InlineEditProps {
  /** The button while not editing: "Rename", "Article: HUGO". */
  buttonText: string;
  /** The box's accessible name. */
  label: string;
  saveText: string;
  value: string;
  maxLength: number;
  /** A <datalist> id to offer values from. */
  list?: string;
  inputId: string;
  onSave: (value: string) => Promise<boolean>;
}

export const InlineEdit: React.FC<InlineEditProps> = ({ buttonText, label, saveText, value, maxLength, list, inputId, onSave }) => {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) return <button type="button" className="btn btn-secondary pic-view-btn" onClick={() => setDraft(value)}>{buttonText}</button>;
  const save = async () => { if (await onSave(draft)) setDraft(null); };
  return (
    <form className="pic-view-rename" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="sr-only" htmlFor={inputId}>{label}</label>
      <input id={inputId} value={draft} maxLength={maxLength} list={list} autoFocus autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") setDraft(null); }} />
      <button type="submit" className="btn btn-primary pic-view-btn">{saveText}</button>
    </form>
  );
};
