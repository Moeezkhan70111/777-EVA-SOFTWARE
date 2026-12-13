import React, { useState } from "react";
import type { AppRoute } from "../../app/routes";
import { TabStrip } from "../../components/shared/TabStrip";
import { copy } from "../../config/copy";
import type { PendingSupplierBill } from "../../types/desktopApi";
import { BilledBillsPanel } from "./BilledBillsPanel";
import { PendingDeliveriesPanel } from "./PendingDeliveriesPanel";
import { BILL_TARGET, encodeBillTarget } from "./supplierBillDraft";
import { usePendingSupplierBills } from "./usePendingSupplierBills";

// PENDING SUPPLIER BILLS (owner, 13 Dec 2026): "you can see the sessions done by store of suppliers. I click on the
// session to open that session in purchase bill ... I will just add the pricing in that bill to put it on that
// supplier ledger". Replaces the Purchase Bill and Purchase Bills pages.
//
//   Pending Supplier Bills
//   [ Pending 3 | Billed ]
//   Delivery | Supplier | Received | Materials | Packets | Status        a ready row opens its bill to price
//
// A delivery is a store receiving session (RMI-) or a By hand move-in voucher (SIV-) from a supplier. It can be billed
// once: the Billed tab is where a bill is changed or deleted.

const words = copy.pendingSupplierBills;
const TAB = { PENDING: "pending", BILLED: "billed" } as const;
type Tab = (typeof TAB)[keyof typeof TAB];

interface PendingSupplierBillsPageProps {
  onNavigate: (route: AppRoute, id?: string) => void;
}

export const PendingSupplierBillsPage: React.FC<PendingSupplierBillsPageProps> = ({ onNavigate }) => {
  const [tab, setTab] = useState<Tab>(TAB.PENDING);
  const pending = usePendingSupplierBills();
  const ready = pending.value?.filter((row) => row.wait === null).length ?? 0;
  const openDelivery = (row: PendingSupplierBill) => onNavigate("supplier-bill", encodeBillTarget({ kind: row.kind, id: row.id }));
  const openBill = (id: string) => onNavigate("supplier-bill", encodeBillTarget({ kind: BILL_TARGET, id }));

  return (
    <div className="page doc-themed cl-page claim-list-page sb-page">
      <header className="cl-head">
        <div className="cl-head-title"><h1>{words.title}</h1></div>
        {pending.value ? <p className="claim-list-summary" role="status">{words.pendingCount(pending.value.length)}</p> : null}
      </header>
      <TabStrip<Tab>
        label={words.tabsLabel}
        active={tab}
        onSelect={setTab}
        items={[
          { id: TAB.PENDING, label: words.tabs.pending, badge: ready > 0 ? String(ready) : undefined },
          { id: TAB.BILLED, label: words.tabs.billed },
        ]}
      />
      {tab === TAB.PENDING ? <PendingDeliveriesPanel pending={pending} onOpen={openDelivery} /> : <BilledBillsPanel onOpen={openBill} />}
    </div>
  );
};
