import React from "react";
import { copy } from "../../config/copy";
import { formatDateTime } from "../../utils/dates";
import type { ShowroomBill } from "./showroomBillReply";

// What stops a cash bill, or what a saved one is, said above the work in words, never by colour alone (R18): a cancelled
// bill and its reason; an edited one and who last edited it; what an edit may change; rates still being read; sizes
// with no rate in the Product List; colours beyond the showroom's.

interface CashBillAlertsProps {
  viewing: ShowroomBill | null;
  editing: boolean;
  pricing: boolean;
  missingRate: readonly string[];
  short: readonly string[];
}

const text = copy.showroomBill;

const SavedNotes: React.FC<{ bill: ShowroomBill; editing: boolean }> = ({ bill, editing }) => (
  <>
    {bill.status === "CANCELLED" && (
      <div className="gp-alert gp-alert--warn" role="status">
        <strong>✕ {text.statuses.CANCELLED}</strong> {bill.cancelReason ? `— ${bill.cancelReason}. ` : ""}{text.cancelledBillNote}
      </div>
    )}
    {editing && <div className="gp-alert" role="status"><strong>✎ {text.editingTag}.</strong> {text.editingNote}</div>}
    {!editing && bill.editCount > 0 && bill.editedBy && (
      <div className="gp-alert" role="status" data-testid="cash-bill-edited">{text.editedNote(bill.editedBy, formatDateTime(bill.editedAt))}</div>
    )}
  </>
);

export const CashBillAlerts: React.FC<CashBillAlertsProps> = ({ viewing, editing, pricing, missingRate, short }) => (
  <>
    {viewing && <SavedNotes bill={viewing} editing={editing} />}
    {pricing && <div className="gp-alert" role="status">{text.pricing}</div>}
    {missingRate.length > 0 && (
      <div className="gp-alert gp-alert--error" role="alert">
        <strong>⚠ {text.missingRateTitle}</strong> {text.missingRateBody(missingRate.join(", "))}
      </div>
    )}
    {short.length > 0 && (
      <div className="gp-alert gp-alert--error" role="alert" data-testid="cash-bill-short">
        <strong>⚠ {text.shortTitle}:</strong> {text.shortBody(short.join(", "))}
      </div>
    )}
  </>
);
