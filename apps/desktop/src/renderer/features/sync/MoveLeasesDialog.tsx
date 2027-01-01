import React, { useState } from "react";
import type { LeaseDomain } from "@erp/domain";
import { copy } from "../../config/copy";
import { Modal } from "../../components/shared/Modal";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { ConnectedComputer, ConnectedComputers } from "../../types/desktopApi";
import { DOMAIN_ICONS } from "../auth/ProfileIcons";
import { moveLeases, type LeaseMoveRefusal } from "./leaseMoves";

// PC1 makes one computer the writer of any rights (cloud 068): every right, each a switch with who writes it now.
// Nothing moves until Save. A right the cloud refuses because its writer has not proved it sent everything is
// listed with the reason, and only then may the administrator move it anyway, with the consequence said first.

const text = copy.connectedComputers;

type Lease = ConnectedComputers["leases"][number];

export const MoveLeasesDialog: React.FC<{
  computer: ConnectedComputer;
  computers: readonly ConnectedComputer[];
  leases: readonly Lease[];
  onMoved: (allMoved: boolean) => void;
  onClose: () => void;
}> = ({ computer, computers, leases, onMoved, onClose }) => {
  const api = useDesktopApi();
  const [chosen, setChosen] = useState<ReadonlySet<LeaseDomain>>(new Set());
  const [saving, setSaving] = useState(false);
  const [refusals, setRefusals] = useState<LeaseMoveRefusal[]>([]);

  const toggle = (domain: LeaseDomain) => {
    const next = new Set(chosen);
    if (next.has(domain)) next.delete(domain);
    else next.add(domain);
    setChosen(next);
  };

  const run = async (domains: readonly LeaseDomain[], force: boolean) => {
    setSaving(true);
    const refused = await moveLeases(api, computer.deviceId, domains, force, text.moveFailed);
    setSaving(false);
    setRefusals(refused);
    setChosen(new Set(refused.map((refusal) => refusal.domain)));
    if (refused.length < domains.length) onMoved(refused.length === 0);
    if (refused.length === 0) onClose();
  };

  const forceable = refusals.filter((refusal) => refusal.canForce).map((refusal) => refusal.domain);
  const footer = (
    <div className="prf-dialog-actions">
      <span className="prf-dialog-count">{text.moveCount(chosen.size)}</span>
      <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>{text.dialogCancel}</button>
      {forceable.length > 0 ? (
        <button type="button" className="btn btn-danger" disabled={saving} onClick={() => void run(forceable, true)}>{text.moveForce}</button>
      ) : null}
      <button type="button" className="btn btn-primary" disabled={saving || chosen.size === 0} onClick={() => void run([...chosen], false)}>
        {saving ? text.moveSaving : text.moveSave}
      </button>
    </div>
  );

  return (
    <Modal title={text.moveTitle(computer.label)} subtitle={text.moveIntro} onClose={onClose} footer={footer} wide themed>
      <RefusalList refusals={refusals} showForceWarning={forceable.length > 0} />
      <div className="prf-hide-grid">
        {leases.map((lease) => (
          <LeaseOption
            key={lease.domain}
            lease={lease}
            here={lease.holderDeviceId === computer.deviceId}
            ticked={chosen.has(lease.domain)}
            holder={computers.find((candidate) => candidate.deviceId === lease.holderDeviceId) ?? null}
            onToggle={() => toggle(lease.domain)}
          />
        ))}
      </div>
    </Modal>
  );
};

const LeaseOption: React.FC<{
  lease: Lease;
  here: boolean;
  ticked: boolean;
  holder: ConnectedComputer | null;
  onToggle: () => void;
}> = ({ lease, here, ticked, holder, onToggle }) => {
  const title = text.domainTitle[lease.domain];
  const state = here ? " is-held" : ticked ? " is-given" : "";
  return (
    <label className={`prf-hide-option prf-move-option${state}`}>
      <input type="checkbox" checked={here || ticked} disabled={here} aria-label={text.moveRightLabel(title)} onChange={onToggle} />
      <span className="prf-right-icon" aria-hidden="true">{DOMAIN_ICONS[lease.domain]}</span>
      <span className="prf-hide-name">
        {title}
        <span className="prf-move-from">{here ? text.moveWritesHere : holderLine(lease, holder)}</span>
      </span>
    </label>
  );
};

/** Who writes it now, and, when that computer may not have sent everything, that too. */
function holderLine(lease: Lease, holder: ConnectedComputer | null): string {
  if (lease.holderDeviceId === null) return text.moveNobody;
  const where = text.moveNowOn(holder?.label ?? lease.holderLabel ?? text.unknownComputer);
  if (holder === null || holder.outboxPending === null) return `${where} · ${text.moveUnsentUnknown}`;
  return holder.outboxPending > 0 ? `${where} · ${text.moveUnsent(holder.outboxPending)}` : where;
}

const RefusalList: React.FC<{ refusals: readonly LeaseMoveRefusal[]; showForceWarning: boolean }> = ({ refusals, showForceWarning }) => {
  if (refusals.length === 0) return null;
  return (
    <div className="prf-move-refused" role="alert">
      <strong>⚠ {text.moveRefusedTitle}</strong>
      <ul>
        {refusals.map((refusal) => (
          <li key={refusal.domain}>
            <b>{text.domainTitle[refusal.domain]}:</b> {refusal.reason}
          </li>
        ))}
      </ul>
      {showForceWarning ? <p className="prf-small-note">{text.moveForceWarning}</p> : null}
    </div>
  );
};
