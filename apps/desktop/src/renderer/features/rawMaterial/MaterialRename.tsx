import React, { useState } from "react";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";

// RENAMING A MATERIAL IN THE STORE (owner, 2 Jan 2027: "give edit product name option in store, not the one with QR,
// everything else"). A material's name is its answers (ARTICLE, COLOUR, …), so the name is edited answer by answer and
// the new name is shown before saving. The data layer decides (itemRename.ts): it refuses a material with QR labels, a
// name another material already has, and an empty required answer, and says why; this only asks.

interface Answer {
  key: string;
  label: string;
  value: string;
}

const text = copy.materialRename;

/** The material's own answers, in the order its name reads. */
const answersOf = (attributes: ReadonlyArray<Record<string, unknown>>): Answer[] =>
  attributes
    .filter((value) => String(value.field_type ?? "") !== "UNIT")
    .map((value) => ({ key: String(value.field_key), label: String(value.label), value: String(value.text_value ?? value.number_value ?? "") }));

/** An answer as the store writes it (the data layer's normalizeInventoryText): capitals, single spaces. */
const tidy = (value: string): string => value.normalize("NFKC").trim().toUpperCase().replace(/\s+/g, " ");

/** The name as it will read: the category path the name starts with, then each answer. */
const previewName = (displayName: string, before: Answer[], typed: Record<string, string>): string => {
  const parts = displayName.split(" — ");
  const path = parts.slice(0, Math.max(1, parts.length - before.filter((answer) => answer.value).length));
  return [...path, ...before.map((answer) => tidy(typed[answer.key] ?? "")).filter(Boolean)].join(" — ");
};

interface MaterialRenameProps {
  itemId: string;
  displayName: string;
  attributes: ReadonlyArray<Record<string, unknown>>;
  hasLabels: boolean;
  onRenamed: () => Promise<void> | void;
}

export const MaterialRename: React.FC<MaterialRenameProps> = ({ itemId, displayName, attributes, hasLabels, onRenamed }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const answers = answersOf(attributes);
  const [typed, setTyped] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);

  if (hasLabels) return <p className="field-help">{text.locked}</p>;
  if (answers.length === 0) return null;
  if (typed === null) {
    const start = () => setTyped(Object.fromEntries(answers.map((answer) => [answer.key, answer.value])));
    return <button type="button" className="btn btn-secondary" aria-label={text.editFor(displayName)} onClick={start}>{text.edit}</button>;
  }

  const save = async () => {
    setSaving(true);
    try {
      const result = await api.renameInventoryItem(itemId, typed);
      if (!result.accepted) {
        push("error", text.failedTitle, result.reason ?? "");
        return;
      }
      push("success", text.savedTitle, result.displayName ?? "");
      setTyped(null);
      await onRenamed();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="rm-rename" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <p className="field-help">{text.help}</p>
      {answers.map((answer) => (
        <div key={answer.key} className="form-group">
          <label className="input-label" htmlFor={`rm-rename-${answer.key}`}>{answer.label}</label>
          <input id={`rm-rename-${answer.key}`} className="form-input" value={typed[answer.key] ?? ""} disabled={saving}
            onChange={(event) => setTyped({ ...typed, [answer.key]: event.target.value })} />
        </div>
      ))}
      <p className="rm-rename-preview"><span className="section-label">{text.preview}</span> {previewName(displayName, answers, typed)}</p>
      <div className="rm-rename-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? text.saving : text.save}</button>
        <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setTyped(null)}>{text.cancel}</button>
      </div>
    </form>
  );
};
