import React, { useState } from "react";
import { SITE, siteOf, type Site } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import type { ConnectedComputer } from "../../types/desktopApi";
import { PROFILE_ICONS } from "../auth/ProfileIcons";
import { SiteBadge } from "./SiteBadge";

// The chosen computer's site, and on PC1 the one button that moves it to the other site (cloud 063,
// docs/65 phase 1). The cloud refuses anyone but the controller, the controller itself, and a computer
// still holding factory work; the dialog shows that refusal in words.

const text = copy.connectedComputers;

export const SiteSection: React.FC<{ computer: ConnectedComputer; canChange: boolean; onChanged: () => void }> = ({
  computer,
  canChange,
  onChanged,
}) => {
  const [confirming, setConfirming] = useState(false);
  if (computer.site === null) {
    return (
      <div className="prf-detail-section">
        <span className="prf-small-label">{text.siteTitle}</span>
        <p className="prf-muted-line">{text.siteUnknown}</p>
      </div>
    );
  }
  const site = siteOf(computer.site);
  const target: Site = site === SITE.SHOWROOM ? SITE.FACTORY : SITE.SHOWROOM;
  return (
    <div className="prf-detail-section">
      <div className="prf-section-head">
        <span className="prf-small-label">{text.siteTitle}</span>
        {canChange ? (
          <button type="button" className="btn btn-secondary prf-screens-btn" onClick={() => setConfirming(true)}>
            <span className="prf-btn-icon">{target === SITE.SHOWROOM ? PROFILE_ICONS.showroom : PROFILE_ICONS.factory}</span>
            {target === SITE.SHOWROOM ? text.makeShowroom : text.makeFactory}
          </button>
        ) : (
          <span className="prf-account-note">{text.siteOnlyPc1}</span>
        )}
      </div>
      <p className="prf-muted-line">
        <SiteBadge site={site} />
        {site === SITE.SHOWROOM ? text.siteShowroomNote : text.siteFactoryNote}
      </p>
      {confirming ? (
        <SiteConfirm computer={computer} from={site} to={target} onChanged={onChanged} onClose={() => setConfirming(false)} />
      ) : null}
    </div>
  );
};

const SiteConfirm: React.FC<{ computer: ConnectedComputer; from: Site; to: Site; onChanged: () => void; onClose: () => void }> = ({
  computer,
  from,
  to,
  onChanged,
  onClose,
}) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const save = async (): Promise<string | null> => {
    try {
      const reply = await api.setComputerSite(computer.deviceId, to);
      if (!reply.accepted) return reply.reason ?? text.siteSaveFailed;
      push("success", text.siteSavedTitle(computer.label, text.site[to]), text.siteSavedBody);
      onChanged();
      return null;
    } catch (cause) {
      return cause instanceof Error && cause.message ? cause.message : text.siteSaveFailed;
    }
  };
  return (
    <ConfirmDialog
      title={text.siteConfirmTitle(computer.label, text.site[to])}
      facts={[
        { label: text.siteConfirmComputer, value: computer.label },
        { label: text.siteConfirmFrom, value: text.site[from] },
        { label: text.siteConfirmTo, value: text.site[to] },
      ]}
      explain={to === SITE.SHOWROOM ? text.siteConfirmShowroom : text.siteConfirmFactory}
      confirmLabel={to === SITE.SHOWROOM ? text.makeShowroom : text.makeFactory}
      tone="primary"
      busyLabel={text.siteSaving}
      onConfirm={save}
      onClose={onClose}
    />
  );
};
