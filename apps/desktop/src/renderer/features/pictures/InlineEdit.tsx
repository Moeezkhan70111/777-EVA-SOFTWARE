import React, { useState } from "react";

// One value of a picture changed in place, in the viewer's panel: a box filled with the value now, Save and Cancel.
// Used for the name and for the article (R1: one way to edit a value in the viewer). Escape cancels; Enter saves; keys
// typed here never reach the viewer's own shortcuts.

interface EditFieldProps {
  label: string;
  value: string;
  saveText: string;
  cancelText: string;
  maxLength: number;
  /** A <datalist> id to offer values from. */
  list?: string;
  inputId: string;
  onSave: (value: string) => Promise<boolean>;
  onCancel: () => void;
}

export const EditField: React.FC<EditFieldProps> = ({ label, value, saveText, cancelText, maxLength, list, inputId, onSave, onCancel }) => {
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const done = await onSave(draft);
    setBusy(false);
    if (done) onCancel();
  };
  return (
    <form className="pv-edit" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label htmlFor={inputId}>{label}</label>
      <input id={inputId} value={draft} maxLength={maxLength} list={list} autoFocus autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") onCancel(); }} />
      <div className="pv-edit-actions">
        <button type="button" className="pv-btn pv-btn--ghost" onClick={onCancel}>{cancelText}</button>
        <button type="submit" className="pv-btn pv-btn--primary" disabled={busy}>{saveText}</button>
      </div>
    </form>
  );
};
