import React from "react";
import { copy } from "../../config/copy";
import { VoucherNavigator } from "../billing/VoucherNavigator";
import type { ShowroomBill } from "./showroomBillReply";

// Cash Customer Billing's top bar, as the factory bill's: the title, the bill's number (or New, or Editing), ‹ ›, Edit
// on a saved bill, and Print.

interface CashBillTopbarProps {
  viewing: ShowroomBill | null;
  editing: boolean;
  canPrev: boolean;
  canNext: boolean;
  busy: boolean;
  onPrev: () => void;
  onNext: () => void;
  onGo: (typed: string) => void;
  onEdit: () => void;
  onPrint: () => void;
}

const text = copy.showroomBill;

const Tag: React.FC<{ viewing: ShowroomBill | null; editing: boolean }> = ({ viewing, editing }) => {
  if (editing) return <span className="bill-topbar-tag">{text.editingTag}</span>;
  if (!viewing) return <span className="bill-topbar-tag">{copy.billing.newBill}</span>;
  if (viewing.status === "CANCELLED") return <span className="badge badge-err">✕ {text.statuses.CANCELLED}</span>;
  return null;
};

export const CashBillTopbar: React.FC<CashBillTopbarProps> = ({ viewing, editing, canPrev, canNext, busy, onPrev, onNext, onGo, onEdit, onPrint }) => (
  <header className="gp-topbar">
    <div className="gp-topbar-main">
      <h1 className="page-title">{text.billTitle}</h1>
      <div className="bill-topbar-no">
        <span className="gp-nav-prefix">No.</span>
        <strong data-testid="voucher-number">{viewing?.code ?? "—"}</strong>
        <Tag viewing={viewing} editing={editing} />
      </div>
    </div>
    <div className="gp-topbar-actions">
      <VoucherNavigator canPrev={canPrev && !editing} canNext={canNext && !editing} busy={busy} onPrev={onPrev} onNext={onNext} onGo={onGo} />
      {viewing?.status === "SAVED" && !editing && (
        <button type="button" className="btn btn-secondary" onClick={onEdit} disabled={busy} data-testid="edit-bill">{text.editBill}</button>
      )}
      <button type="button" className="btn btn-secondary" onClick={onPrint} disabled={busy || !viewing || editing} data-testid="print-voucher">
        {copy.billing.printVoucher}
      </button>
    </div>
  </header>
);
