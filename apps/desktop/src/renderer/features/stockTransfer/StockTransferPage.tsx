import React, { useState } from "react";
import { LEASE_DOMAIN, STOCK_TRANSFER_DIRECTION, TRANSFER_STEP, transferStepLease, type LeaseDomain } from "@erp/domain";
import { Pager } from "../../components/shared/Pager";
import { TabStrip } from "../../components/shared/TabStrip";
import { copy } from "../../config/copy";
import { useWriteLease } from "../sync/useWriteLease";
import { TransferDialog } from "./TransferDialog";
import { TransferForm } from "./TransferForm";
import { TransferList } from "./TransferList";
import { TRANSFER_TAB, TRANSFER_TABS, type MayWrite, type TransferTab } from "./stockTransferRules";
import { useTransferList, useTransferWrites } from "./useStockTransfers";
import type { Transfer } from "./stockTransferReply";

// STOCK TRANSFER (docs/65 phase 3): cartons between the factory and the showroom. The list of transfers by status is the
// page; one opens in a dialog to receive it, settle a short, edit or cancel it. New transfer opens the form.
//
// docs/56: one primary action (New transfer, where this computer may send), the open work first (In transit, with its
// shorts flagged in words), every step offered only where it can be written (stockTransferRules.transferActions).

const text = copy.stockTransfer;
/** The factory sends to the showroom; the showroom's return comes with showroom mode (phase 4). */
const FACTORY_SENDS = STOCK_TRANSFER_DIRECTION.TO_SHOWROOM;

const useMayWrite = (): MayWrite => {
  const cartons = useWriteLease(LEASE_DOMAIN.CARTON_STOCK);
  const showroom = useWriteLease(LEASE_DOMAIN.SHOWROOM_STOCK);
  return (domain: LeaseDomain) => (domain === LEASE_DOMAIN.SHOWROOM_STOCK ? showroom.canWrite : cartons.canWrite);
};

export const StockTransferPage: React.FC = () => {
  const [tab, setTab] = useState<TransferTab>(TRANSFER_TAB.SENT);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: Transfer | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useTransferList(tab);
  const writes = useTransferWrites(() => void list.reload());
  const mayWrite = useMayWrite();
  const canSend = mayWrite(transferStepLease(FACTORY_SENDS, TRANSFER_STEP.SEND));

  const chooseTab = (next: TransferTab) => {
    setTab(next);
    list.setPage(1);
  };
  const finished = (message: string) => {
    setForm(null);
    setNotice(message);
  };

  return (
    <div className="page-stack st-page doc-themed">
      <div className="st-toolbar">
        <TabStrip label={text.tabsLabel} className="st-tabs" active={tab} onSelect={chooseTab}
          items={TRANSFER_TABS.map((id) => ({ id, label: text.tabs[id] }))} />
        {canSend ? (
          <button type="button" className="btn btn-primary st-new" onClick={() => { setNotice(null); setForm({ editing: null }); }}>
            + {text.newTransfer}
          </button>
        ) : null}
      </div>
      {notice ? <p className="mpr-outcome is-saved st-notice" role="status">{notice}</p> : null}
      <TransferList tab={tab} list={list} onOpen={setOpenId} />
      {list.value.pages > 1 ? <Pager page={list.page} pages={list.value.pages} onPage={list.setPage} /> : null}
      {openId ? (
        <TransferDialog transferId={openId} writes={writes} mayWrite={mayWrite} onClose={() => setOpenId(null)}
          onEdit={(transfer) => { setOpenId(null); setForm({ editing: transfer }); }} />
      ) : null}
      {form ? (
        <TransferForm editing={form.editing} direction={FACTORY_SENDS} writes={writes} onClose={() => setForm(null)} onDone={finished} />
      ) : null}
    </div>
  );
};
