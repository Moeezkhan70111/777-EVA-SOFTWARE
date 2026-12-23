import React, { useState } from "react";
import { ColorSwatch } from "../../components/shared/ColorSwatch";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { formatDate, formatDayMonth, toIsoDate } from "../../utils/dates";
import { byMachine, cartonsOf, dozensText, type DraftLine, type MachineGroup } from "./manualProductionDraft";
import type { SaveOutcome } from "./useProductionList";
import { COMPLETE_BUTTON_ID } from "./TodayStrip";

// STEP 3, THE LIST: everything added, one block per machine, each line removable, the totals, and "Save production"
// (asks first: every line is saved together, or none). Kept on this computer until it is saved or cleared.
//
// The UI/UX pass (owner, 25 Nov 2026): the table is as wide as its figures, dozens first and in bold, cartons quieter
// (Pareto); once a save leaves every machine in, the outcome says so and takes the operator to Complete (peak-end).

const text = copy.manualProductionPage;

interface ProductionListCardProps {
  lines: readonly DraftLine[];
  saving: boolean;
  outcome: SaveOutcome | null;
  onRemove: (key: string) => void;
  onClear: () => void;
  onSave: () => Promise<string | null>;
  /** The production day, `YYYY-MM-DD`: today unless an earlier day is chosen. */
  date: string;
  /** Every machine has production saved today and the day is not complete yet. */
  allIn: boolean;
}

/** Back to the top of the page, to "Complete today's production". */
const goToComplete = () => {
  const button = document.getElementById(COMPLETE_BUTTON_ID);
  if (!button) return;
  if (typeof button.scrollIntoView === "function") button.scrollIntoView({ behavior: "smooth", block: "center" });
  button.focus({ preventScroll: true });
};

const lineName = (line: DraftLine): string => `${line.machineName} ${line.article} ${line.size} ${line.color}`;

const MachineBlock: React.FC<{ group: MachineGroup; onRemove: (key: string) => void }> = ({ group, onRemove }) => (
  <div className="mnp-machine-block">
    <h3 className="mnp-machine-name">{text.listMachine(group.machineName, dozensText(group.cartons))}</h3>
    <table className="data-table mnp-lines">
      <caption className="sr-only">{group.machineName}</caption>
      <thead>
        <tr>
          <th scope="col">{text.colArticle}</th>
          <th scope="col">{text.colSize}</th>
          <th scope="col">{text.colColour}</th>
          <th scope="col" className="rp-num">{text.colDozens}</th>
          <th scope="col" className="rp-num">{text.colCartons}</th>
          <th scope="col"><span className="sr-only">{text.remove}</span></th>
        </tr>
      </thead>
      <tbody>
        {group.lines.map((line) => (
          <tr key={line.key}>
            <td><strong>{line.article}</strong></td>
            <td>{line.size}</td>
            <td><span className="mnp-colour"><ColorSwatch color={line.color} />{line.color}</span></td>
            <td className="rp-num"><strong>{dozensText(line.cartons)}</strong></td>
            <td className="rp-num">{line.cartons.toLocaleString()}</td>
            <td className="mnp-remove-cell">
              <button type="button" className="btn btn-ghost btn-sm" aria-label={text.removeLabel(lineName(line))} onClick={() => onRemove(line.key)}>{text.remove}</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** "Every machine is in", for today or for the earlier day the page shows (`earlierDay`, as written on screen). */
const AllIn: React.FC<{ earlierDay: string | null }> = ({ earlierDay }) => (
  <p className="mnp-all-in">
    {earlierDay ? text.earlierDay.allInNext(earlierDay) : text.allInNext}{" "}
    <button type="button" className="btn btn-secondary btn-sm" onClick={goToComplete}>{earlierDay ? text.earlierDay.goToComplete(earlierDay) : text.goToComplete} ↑</button>
  </p>
);

const Outcome: React.FC<{ outcome: SaveOutcome; allIn: boolean; earlierDay: string | null }> = ({ outcome, allIn, earlierDay }) =>
  outcome.kind === "saved" ? (
    <div className="mpr-outcome is-saved" role="status">
      <p>✓ {text.saved(outcome.lines, dozensText(outcome.cartons))} {outcome.date ? text.savedFor(formatDate(outcome.date)) : null} {outcome.duplicates > 0 ? text.savedAgain : null}</p>
      {allIn ? <AllIn earlierDay={earlierDay} /> : null}
    </div>
  ) : (
    <p className="mpr-outcome is-refused" role="alert"><strong>{text.notSaved}</strong> {outcome.message}</p>
  );

export const ProductionListCard: React.FC<ProductionListCardProps> = ({ lines, saving, outcome, onRemove, onClear, onSave, allIn, date }) => {
  const [confirming, setConfirming] = useState(false);
  const past = date !== toIsoDate();
  const groups = byMachine(lines);
  const cartons = cartonsOf(lines);
  return (
    <section className="card mnp-card mnp-list-card" aria-labelledby="mnp-list-title">
      <div className="mnp-card-head">
        <h2 id="mnp-list-title" className="mnp-card-title">
          <span className="qr-step-num" aria-hidden="true">3</span>
          {text.listTitle}
        </h2>
        {lines.length > 0 ? <span className="mnp-list-totals">{text.listTotals(lines.length, dozensText(cartons), cartons)}</span> : null}
      </div>
      {lines.length === 0 ? <StateView kind="empty" compact title={text.listEmptyTitle} hint={text.listEmptyHint} /> : null}
      {groups.map((group) => <MachineBlock key={group.machineId} group={group} onRemove={onRemove} />)}
      {lines.length > 0 ? (
        <div className="mnp-actions">
          <button type="button" className="btn btn-secondary" onClick={onClear} disabled={saving}>{text.clearList}</button>
          <button type="button" className="btn btn-primary mnp-save" onClick={() => setConfirming(true)} disabled={saving}>{saving ? text.saving : text.save}</button>
        </div>
      ) : null}
      {outcome ? <Outcome outcome={outcome} allIn={allIn} earlierDay={past ? formatDayMonth(date) : null} /> : null}
      {confirming ? (
        <ConfirmDialog
          title={text.saveTitle}
          facts={[
            { label: text.factProductionDate, value: formatDate(date) },
            { label: text.factLines, value: lines.length.toLocaleString() },
            { label: text.factMachines, value: groups.map((group) => group.machineName).join(", ") },
            { label: text.factDozens, value: dozensText(cartons) },
            { label: text.factCartons, value: cartons.toLocaleString() },
          ]}
          explain={past ? text.pastDateNote(formatDate(date)) : text.saveExplain}
          confirmLabel={text.save}
          busyLabel={text.saving}
          tone="primary"
          onConfirm={onSave}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </section>
  );
};
