import React, { useState } from "react";
import { copy } from "../../config/copy";
import { Modal } from "../../components/shared/Modal";
import { NAV_ICONS } from "../navigation/NavIcons";
import { HIDEABLE_SECTIONS } from "./hideableScreens";

// PC1 chooses which pages to hide on one computer: the sidebar's sections and pages, each a switch
// with the sidebar's own icon (Recognition over Recall). Saved as one list; nothing changes until Save.

const text = copy.connectedComputers;

export const HideScreensDialog: React.FC<{
  computerLabel: string;
  initial: readonly string[];
  onSave: (screens: string[]) => Promise<string | null>;
  onClose: () => void;
}> = ({ computerLabel, initial, onSave, onClose }) => {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (route: string) => {
    const next = new Set(chosen);
    if (next.has(route)) next.delete(route);
    else next.add(route);
    setChosen(next);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    const refusal = await onSave([...chosen].sort());
    setSaving(false);
    if (refusal === null) onClose();
    else setError(refusal);
  };

  const footer = (
    <div className="prf-dialog-actions">
      <span className="prf-dialog-count">{text.dialogCount(chosen.size)}</span>
      <button type="button" className="btn btn-ghost" disabled={saving || chosen.size === 0} onClick={() => setChosen(new Set())}>
        {text.dialogClear}
      </button>
      <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>{text.dialogCancel}</button>
      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
        {saving ? text.dialogSaving : text.dialogSave}
      </button>
    </div>
  );

  return (
    <Modal title={text.dialogTitle(computerLabel)} subtitle={text.dialogIntro} onClose={onClose} footer={footer} wide themed>
      {error !== null ? <p className="auth-error" role="alert">{error}</p> : null}
      <div className="prf-hide-sections">
        {HIDEABLE_SECTIONS.map((section) => (
          <fieldset key={section.id} className="prf-hide-section">
            <legend className="prf-group-label">{section.label}</legend>
            <div className="prf-hide-grid">
              {section.items.map((entry) => {
                const hidden = chosen.has(entry.route);
                return (
                  <label key={entry.route} className={`prf-hide-option${hidden ? " is-hidden" : ""}`}>
                    <input
                      type="checkbox"
                      checked={hidden}
                      aria-label={text.hideScreenLabel(entry.label)}
                      onChange={() => toggle(entry.route)}
                    />
                    <span className="prf-right-icon" aria-hidden="true">{NAV_ICONS[entry.icon]}</span>
                    <span className="prf-hide-name">{entry.label}</span>
                    <span className="prf-hide-state" aria-hidden="true">{hidden ? text.hiddenBadge : ""}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </Modal>
  );
};

