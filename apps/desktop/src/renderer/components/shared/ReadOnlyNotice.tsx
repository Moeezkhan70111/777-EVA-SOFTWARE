import React, { useEffect, useId } from "react";
import { copy } from "../../config/copy";
import { useReadOnlyReporter } from "../../state/ReadOnlyContext";
import type { WriteLeaseStatus } from "../../types/desktopApi";

// The one way a screen says "this domain is written on another computer" (docs/37 section W).
// Inside the app it draws nothing on the page: it hands its sentence to the read-only badge beside the bell
// (owner, 23 Dec 2026: the bar was "too annoying"; ../layout/ReadOnlyBadge.tsx). A screen shown on its own, outside the
// app (a test), still says it in a bar with a lock, in words, never by colour alone (R18).

/** The sentence for a refusal, or null when this computer may write. */
export const readOnlyReason = (status: WriteLeaseStatus): string | null => {
  if (status.canWrite) return null;
  const what = copy.writeLease.domainName[status.domain];
  switch (status.reason) {
    case "HELD_ELSEWHERE":
      return copy.writeLease.heldElsewhere(what, status.holderLabel);
    case "NOT_HELD":
      return copy.writeLease.notHeld(what);
    case "CATCHING_UP":
      return copy.writeLease.catchingUp(what);
    case "NO_LEASE_INFO":
      return copy.writeLease.noLeaseInfo(what);
    default:
      return copy.writeLease.notReady;
  }
};

export const ReadOnlyNotice: React.FC<{ status: WriteLeaseStatus | null }> = ({ status }) => {
  const reason = status === null ? null : readOnlyReason(status);
  const reporter = useReadOnlyReporter();
  const id = useId();
  useEffect(() => {
    if (reporter === null) return undefined;
    reporter.report(id, reason);
    return () => reporter.report(id, null);
  }, [reporter, id, reason]);
  if (reason === null || reporter !== null) return null;
  return (
    <div className="read-only-notice" role="status" data-testid="read-only-notice">
      <span className="read-only-notice-icon" aria-hidden="true">🔒</span>
      <div>
        <div className="read-only-notice-title">{copy.writeLease.readOnlyTitle}</div>
        <div className="read-only-notice-body">{reason}</div>
      </div>
    </div>
  );
};
