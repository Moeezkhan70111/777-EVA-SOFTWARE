import React, { useState } from "react";
import { LEASE_DOMAIN, PERMISSION, SITE, STOCK_TRANSFER_DIRECTION, TRANSFER_STEP, transferStepLease, type LeaseDomain, type Site, type StockTransferDirection } from "@erp/domain";
import { Pager } from "../../components/shared/Pager";
import { TabStrip } from "../../components/shared/TabStrip";
import { copy } from "../../config/copy";
import { useWriteLease } from "../sync/useWriteLease";
import { hasPermission } from "../auth/session";
import { useSession } from "../auth/SessionContext";
import { useOwnSite } from "../showroom/useOwnSite";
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
//
// SHOWROOM MODE (phase 4): a factory computer sends to the showroom, a showroom computer returns to the factory. A step
// is offered only on its writer's computer, to a person with its permission, under its lease; the main process checks
// all three again.

const text = copy.stockTransfer;
/** What a computer of each site sends. */
const SENDS: Readonly<Record<Site, StockTransferDirection>> = {
  FACTORY: STOCK_TRANSFER_DIRECTION.TO_SHOWROOM,
  SHOWROOM: STOCK_TRANSFER_DIRECTION.TO_FACTORY,
};

/** A step's lease is its writer's (transferStepLease), so the lease also says which site and permission it needs. */
const useMayWrite = (site: Site): MayWrite => {
  const { user } = useSession();
  const cartons = useWriteLease(LEASE_DOMAIN.CARTON_STOCK);
  const showroom = useWriteLease(LEASE_DOMAIN.SHOWROOM_STOCK);
  const showroomStep = site === SITE.SHOWROOM && showroom.canWrite && hasPermission(user, PERMISSION.SHOWROOM);
  const factoryStep = site === SITE.FACTORY && cartons.canWrite && hasPermission(user, PERMISSION.CARTON_STOCK_ADMIN);
  return (domain: LeaseDomain) => (domain === LEASE_DOMAIN.SHOWROOM_STOCK ? showroomStep : factoryStep);
};

export const StockTransferPage: React.FC = () => {
  const [tab, setTab] = useState<TransferTab>(TRANSFER_TAB.SENT);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: Transfer | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useTransferList(tab);
  const writes = useTransferWrites(() => void list.reload());
  const { user } = useSession();
  const site = useOwnSite(user?.id);
  const sends = SENDS[site];
  const mayWrite = useMayWrite(site);
  const canSend = mayWrite(transferStepLease(sends, TRANSFER_STEP.SEND));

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
        <TransferForm editing={form.editing} direction={form.editing?.direction ?? sends} writes={writes} onClose={() => setForm(null)} onDone={finished} />
      ) : null}
    </div>
  );
};
