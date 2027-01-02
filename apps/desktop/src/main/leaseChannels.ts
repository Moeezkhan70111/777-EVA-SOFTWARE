// WHICH IPC CHANNELS WRITE A LEASED DOMAIN — the one list (docs/37 section W).
//
// Under the single-writer model a write to the raw material store or to master data is made only
// on the computer holding that domain's lease. The cloud refuses anything else (cloud migrations
// 011-013). leaseGuard.ts refuses it HERE first, at the moment of the write, so an operator is told
// "read-only on this computer" instead of finding a dead letter days later.
//
// Enforced: the raw material store, master data, carton stock (docs/42), and sales and accounts now that bills
// and cash vouchers replicate (docs/43). The other two (machine programs, approvals) are enforced when
// they replicate: leasing them before then would lock a computer out of work nothing else can see.
//
// Materials, their categories and units are written under the store's lease with their stock (cloud 031, docs/47),
// so an item import or a removal that deletes stock history is one lease, the store's. BOTH remains for the backfill.
// A channel that writes BOTH needs both
// leases. In phase 1 one computer holds both (docs/37 W.1), so this never splits a write.
//
// leaseChannels.test.ts reads every handler module that registers through the guarded ipcMain and
// fails on any channel that is in neither list below and is not plainly a read. A new write has to
// be classified to exist.

import { LEASE_DOMAIN, type LeaseDomain } from "@erp/domain";
import { IPC } from "../shared/ipcChannels";

const STORE: readonly LeaseDomain[] = [LEASE_DOMAIN.RAW_MATERIAL_STORE];
const MASTER: readonly LeaseDomain[] = [LEASE_DOMAIN.MASTER_DATA];
/** Parties and party groups: their own lease, held by the accounts computer, PC1 (cloud 035, docs/51, docs/55). */
const PARTIES: readonly LeaseDomain[] = [LEASE_DOMAIN.PARTIES];
/** The Pictures page, on a computer of its own (21 Dec 2026, cloud 066). */
const PICTURES: readonly LeaseDomain[] = [LEASE_DOMAIN.PICTURES];
/** The Salaries page, on a computer of its own (22 Dec 2026, cloud 067). */
const SALARIES: readonly LeaseDomain[] = [LEASE_DOMAIN.SALARIES];
const BOTH: readonly LeaseDomain[] = [LEASE_DOMAIN.MASTER_DATA, LEASE_DOMAIN.RAW_MATERIAL_STORE];
const CARTONS: readonly LeaseDomain[] = [LEASE_DOMAIN.CARTON_STOCK];
/** The showroom's own writes (docs/65 phase 4): its cash bills, under the showroom's lease. */
const SHOWROOM: readonly LeaseDomain[] = [LEASE_DOMAIN.SHOWROOM_STOCK];
const SALES: readonly LeaseDomain[] = [LEASE_DOMAIN.SALES_DISPATCH];
const ACCOUNTS: readonly LeaseDomain[] = [LEASE_DOMAIN.ACCOUNTS];
/** Customer orders: their own lease, held by the boss's computer, PC3 (cloud 042, 24 Nov 2026). */
const ORDERS: readonly LeaseDomain[] = [LEASE_DOMAIN.ORDERS];
/** A gatepass moves the carton figure and is a sales document, with the bill it makes. */
const CARTONS_AND_SALES: readonly LeaseDomain[] = [LEASE_DOMAIN.CARTON_STOCK, LEASE_DOMAIN.SALES_DISPATCH];

export const LEASED_CHANNELS: Readonly<Record<string, readonly LeaseDomain[]>> = {
  // ── Raw material store: label runs, receiving, issuing, Dana, hand moves, stock ──
  [IPC.generateRawMaterialQrBatch]: STORE,
  [IPC.deleteRawMaterialQrBatch]: STORE,
  [IPC.startRawMaterialReceivingSession]: STORE,
  [IPC.closeRawMaterialReceivingSession]: STORE,
  [IPC.rawMaterialReceiptScan]: STORE,
  [IPC.startRawMaterialIssueSession]: STORE,
  [IPC.closeRawMaterialIssueSession]: STORE,
  [IPC.rawMaterialIssueScan]: STORE,
  [IPC.machineProgramStoreOutSaveBatch]: STORE,
  [IPC.issueMachineProgramDana]: STORE,
  [IPC.returnMachineProgramUpper]: STORE,
  [IPC.issueUpperToMachine]: STORE,
  [IPC.moveRawMaterialByHand]: STORE,
  // A Move In voucher moves the balance by the same write, and travels under the store lease (docs/49).
  [IPC.saveHandVoucher]: STORE,
  [IPC.editHandVoucher]: STORE,
  [IPC.deleteHandVoucher]: STORE,
  // Taking a scan back moves the balance back the other way (local 139).
  [IPC.reverseStoreScans]: STORE,
  [IPC.adjustInventoryStock]: STORE,
  // Approving a correction changes the stock it corrects.
  [IPC.reviewStockCorrectionRequest]: STORE,

  // ── Master data: materials and their taxonomy, units, parties, machines, work sections ──
  [IPC.createWorkSection]: MASTER,
  // The colour list (docs/45).
  [IPC.createColorTranslation]: MASTER,
  [IPC.updateColorTranslation]: MASTER,
  [IPC.deleteColorTranslation]: MASTER,
  [IPC.setRawMaterialMovementConfig]: STORE,
  [IPC.applyRawMaterialSetupToCategory]: STORE,
  [IPC.createInventoryUnit]: STORE,
  [IPC.createInventoryUnitConversion]: STORE,
  [IPC.createInventoryCategory]: STORE,
  [IPC.updateInventoryCategory]: STORE,
  [IPC.addInventoryCategoryField]: STORE,
  [IPC.updateInventoryCategoryField]: STORE,
  [IPC.removeInventoryCategoryField]: STORE,
  [IPC.addInventoryFieldOption]: STORE,
  [IPC.deleteInventoryFieldOption]: STORE,
  [IPC.createInventoryItem]: STORE,
  [IPC.setInventoryItemStatus]: STORE,
  [IPC.moveInventoryCategory]: STORE,
  [IPC.moveInventoryItem]: STORE,
  [IPC.setInventoryItemUnitLadder]: STORE,
  [IPC.applyUnitLadderToColours]: STORE,
  [IPC.saveUnitLadderPreset]: STORE,
  [IPC.deleteUnitLadderPreset]: STORE,
  [IPC.removeInventoryCategory]: STORE,
  [IPC.setInventoryItemUnit]: STORE,
  [IPC.updateInventoryItemPrice]: STORE,
  [IPC.renameInventoryItem]: STORE,
  // Parties are written on the accounts computer, PC1: their own lease, not MASTER_DATA (cloud 035, docs/51, docs/55).
  [IPC.createPartyGroup]: PARTIES,
  [IPC.createParty]: PARTIES,
  [IPC.addPartiesFromList]: PARTIES,
  [IPC.updateParty]: PARTIES,
  // A customer's discount rules travel with the customer (27 Nov 2026): written where PARTIES is held, and nowhere else.
  [IPC.createPartyProductGroupDiscount]: PARTIES,
  [IPC.createPartyArticleSeriesDiscount]: PARTIES,
  [IPC.createPartyArticleDiscount]: PARTIES,
  [IPC.createPartyPriceRangeDiscount]: PARTIES,
  [IPC.deleteParty]: PARTIES,
  [IPC.createMachine]: MASTER,
  [IPC.setMachineStatus]: MASTER,
  [IPC.addMachine]: MASTER,
  [IPC.assignMachineContractor]: MASTER,
  // Sending a record again is a new revision of it: only the holder may.
  [IPC.sendMasterRecordAgain]: MASTER,

  // ── Both: master data whose change rewrites stock history (docs/37 W.5) ──
  [IPC.importInventoryItems]: STORE,
  [IPC.deleteInventoryItem]: STORE,
  [IPC.removeInventoryItemForGood]: STORE,
  [IPC.correctInventoryItemUnit]: STORE,
  // Approving a removal deletes the item, or the category, with its stock history.
  [IPC.reviewRemovalRequest]: STORE,
  // Closing a program puts its cut size back in the store: a stock movement, on a material (and
  // category) it creates the first time. Both are leased writes, so closing is too (found
  // 2026-10-26, when stock movements began to replicate). The program's other store steps --
  // store out, Dana, upper return -- were already store-leased, so its whole life is on the holder.
  [IPC.completeMachineProgramProduction]: STORE,
  // The backfill sends master records and stock history: only the holder of both, caught up.
  [IPC.runBackfill]: BOTH,

  // ── Carton stock: every movement of the carton figure (docs/42 section 6) ──
  // One writer for all four, so no two computers can take the same cartons out, and Manual
  // Production's machine-day program and contractor ledger -- which do not replicate -- are never
  // split. A gatepass is here because it takes its cartons out the moment it is made.
  [IPC.recordManualProduction]: CARTONS,
  [IPC.voidManualProduction]: CARTONS,
  // The Manual Production page's Save is the same write, many lines at once. Completing the day is written where
  // production is: its record travels under the carton lease (docs/48).
  [IPC.saveManualProduction]: CARTONS,
  [IPC.completeProductionDay]: CARTONS,
  // Editing today's production reverses entries and records new ones: the same writes as Void and Save.
  [IPC.editManualProduction]: CARTONS,
  [IPC.adjustCartonStock]: CARTONS,
  [IPC.adjustBStock]: CARTONS,
  [IPC.postCartonStockAdjustment]: CARTONS,
  [IPC.saveShowroomBill]: SHOWROOM,
  [IPC.editShowroomBill]: SHOWROOM,
  [IPC.cancelShowroomBill]: SHOWROOM,
  [IPC.receiveShowroomPayment]: SHOWROOM,
  [IPC.reverseShowroomPayment]: SHOWROOM,
  [IPC.reopenShowroomDay]: SHOWROOM,
  [IPC.closeShowroomDay]: SHOWROOM,
  // The "+" beside Colour on Stock Adjustment: a colour of a product is product master data (docs/43, docs/47).
  [IPC.addArticleColor]: MASTER,
  [IPC.removeArticleColor]: MASTER,
  [IPC.renameArticleColor]: MASTER,
  // Asked for from Enter Orders on the orders computer, added by the Product Master computer by itself (27 Nov 2026).
  [IPC.requestArticleColor]: ORDERS,
  // An employee and their salary: under their own lease since 22 Dec 2026 (cloud 067), no longer where cash vouchers are.
  [IPC.createEmployee]: SALARIES,
  [IPC.incrementEmployeeSalary]: SALARIES,
  [IPC.fireEmployee]: SALARIES,
  [IPC.updateEmployee]: SALARIES,
  [IPC.deleteEmployee]: SALARIES,
  [IPC.createGatepass]: CARTONS_AND_SALES,
  [IPC.cancelGatepass]: CARTONS_AND_SALES,
  // An edit puts back and takes cartons and changes the bill; a delete changes only the gatepass record.
  [IPC.editGatepass]: CARTONS_AND_SALES,
  [IPC.deleteGatepass]: SALES,

  // ── Product master: products, their colours and prices, and how they are grouped (docs/43) ──
  [IPC.createProduct]: MASTER,
  [IPC.updateProduct]: MASTER,
  [IPC.deleteProductListEntry]: MASTER,
  [IPC.renameProductListEntry]: MASTER,
  [IPC.disableProduct]: MASTER,
  [IPC.enableProduct]: MASTER,
  [IPC.createProductGroup]: MASTER,
  [IPC.createArticleSeries]: MASTER,
  [IPC.createProductType]: MASTER,
  [IPC.createProductSubGroup]: MASTER,
  [IPC.setProductSubGroupHasNoUpper]: MASTER,
  [IPC.createMainGroup]: MASTER,

  // ── Bills: they replicate now, so one computer writes them (docs/43) ──
  [IPC.createSaleVoucher]: SALES,
  // A B bill takes B cartons out (local 143), so bill writes move the carton figure too.
  [IPC.createManualSaleVoucher]: CARTONS_AND_SALES,
  [IPC.enterGatepassBill]: SALES,
  [IPC.updateSaleVoucher]: SALES,
  [IPC.addVoucherLineItem]: CARTONS_AND_SALES,
  [IPC.updateVoucherLineItem]: CARTONS_AND_SALES,
  [IPC.deleteVoucherLineItem]: CARTONS_AND_SALES,
  [IPC.deleteSaleVoucher]: CARTONS_AND_SALES,
  [IPC.saveGatepassDeliveryProof]: SALES,
  // Customer orders travel under the gatepass's lease: written where gatepasses are made, so a gatepass allocates
  // against every order there is (docs/52).
  [IPC.saveCustomerOrder]: ORDERS,
  [IPC.editCustomerOrder]: ORDERS,
  [IPC.cancelCustomerOrder]: ORDERS,
  // A sale return credits the customer and is not sent to the cloud in this release: one computer records them, the
  // one holding the sales lease (owner, 9 Nov 2026; docs/44 §6). Also on the carton QR hold below: refused everywhere
  // while the hold lasts, and only on the sales holder once it is lifted.
  [IPC.returnScan]: SALES,

  // ── Cash vouchers: they replicate now, so one computer writes them (docs/43) ──
  [IPC.createCashVoucher]: ACCOUNTS,
  [IPC.createClaimVoucher]: ACCOUNTS,
  [IPC.updateClaimVoucher]: ACCOUNTS,
  // Pictures under their own lease (21 Dec 2026, cloud 066), no longer where Product Master is written.
  [IPC.addPicture]: PICTURES,
  [IPC.renamePicture]: PICTURES,
  [IPC.removePicture]: PICTURES,
  [IPC.setPictureArticle]: PICTURES,
  [IPC.setPictureThumbnail]: PICTURES,
  [IPC.updateCashVoucher]: ACCOUNTS,
  [IPC.deleteCashVoucher]: ACCOUNTS,
  // An imported old ledger is accounts work, and travels under the accounts lease (docs/50). It is never accounting.
  [IPC.importLedgerArchive]: ACCOUNTS,
  // An opening balance is the accounts' starting position for a party, posted where cash vouchers are (docs/53).
  [IPC.postPartyOpeningBalance]: ACCOUNTS,
  [IPC.reversePartyOpeningBalance]: ACCOUNTS,
  [IPC.correctPartyOpeningBalance]: ACCOUNTS,
  // The previous software's ledgers moved in (docs/53): every party's opening balance at once, and an import withdrawn.
  [IPC.postBulkOpeningBalances]: ACCOUNTS,
  [IPC.withdrawLedgerArchiveBatch]: ACCOUNTS,
  // A purchase bill is written where the supplier balances are, and travels from there (docs/54).
  [IPC.createPurchaseVoucher]: ACCOUNTS,
  [IPC.updatePurchaseVoucher]: ACCOUNTS,
  [IPC.deletePurchaseVoucher]: ACCOUNTS,
  [IPC.createSupplierBill]: ACCOUNTS,
  [IPC.repriceSupplierBill]: ACCOUNTS,
  // Claims are priced, posted, reversed and rejected by Accounts, on the accounts computer (docs/55). The store only asks,
  // inside closing a program (completeMachineProgramProduction, STORE above): it can never post one.
  [IPC.postPartyClaim]: ACCOUNTS,
  [IPC.rejectPartyClaimRequest]: ACCOUNTS,
  [IPC.reversePartyClaim]: ACCOUNTS,
};

/**
 * CARTON QR IS ON HOLD (docs/42 section 9). Every QR action that would move the carton figure. They move
 * it on this computer only, and carton stock is now shared, so one scan would put computers out of step.
 * Labels, lookups and raw material QR are not here: they do not touch the carton figure.
 */
export const CARTON_QR_HOLD_CHANNELS: ReadonlySet<string> = new Set([
  IPC.processScan,
  IPC.receiveProduction,
  IPC.dispatchScan,
  IPC.returnScan,
  IPC.storeEntryScan,
  IPC.storeExitScan,
  IPC.machineProgramCartonIn,
  IPC.markQrCodeDamaged,
  // A new carton label run opens a machine's program for the day, on any computer (docs/43).
  IPC.generateQrBatch,
]);

/**
 * Writes in the same modules that are deliberately NOT leased in Milestone 1, each with its reason.
 * Listed so the classification test can tell "decided" from "forgotten".
 */
export const UNLEASED_WRITE_CHANNELS: Readonly<Record<string, string>> = {
  [IPC.attachLedgerArchiveSource]:
    "An old ledger's PDF kept in this computer's own folder. The file does not travel, and nothing in the ERP changes until the import, which is leased.",
  // The Salaries lock (8 Dec 2026, salariesAccess.ts): this computer's own, never synced, and no ERP record changes.
  [IPC.unlockSalaries]: "Opens Salaries for the signed-in user on this computer only: held in memory, nothing is written.",
  [IPC.lockSalaries]: "Closes Salaries again on this computer: held in memory, nothing is written.",
  [IPC.setSalariesPassword]: "PC1's own Salaries password, a hash in this computer's data folder. It does not travel.",
  // Screens hidden from PC1 (cloud 062): a view setting the cloud itself guards, by computer, not by lease.
  [IPC.setComputerHiddenScreens]: "Hides pages on a computer, from PC1: the cloud accepts it from the factory's named controller only (062), and no ERP record changes.",
  // Stock Transfers (docs/65 phase 3): which lease depends on the transfer's direction, so each handler checks its own
  // step's lease itself before it writes (ipc/stockTransfers.ts, transferStepLease), and the cloud again (072).
  [IPC.sendStockTransfer]: "Checks its step's own lease inside: the sender's (transferStepLease), the carton lease or the showroom's.",
  [IPC.confirmShowroomPayment]: "Checks its own lease inside: the showroom's on the showroom's computer, the accounts lease on PC1 (ipc/showroomBills.ts).",
  [IPC.editStockTransfer]: "Checks its step's own lease inside: the sender's (transferStepLease), by the stored transfer's direction.",
  [IPC.cancelStockTransfer]: "Checks its step's own lease inside: the sender's (transferStepLease), by the stored transfer's direction.",
  [IPC.receiveStockTransfer]: "Checks its step's own lease inside: the receiver's (transferStepLease), by the stored transfer's direction.",
  [IPC.settleStockTransferLine]: "Checks its step's own lease inside: always the factory's carton lease (transferStepLease).",
  [IPC.setComputerSite]: "Sets a computer's site (factory or showroom), from PC1: the cloud accepts it from the factory's named controller only (071), and no ERP record changes.",
  // Moving a lease from PC1 (cloud 068): who may write, guarded by the cloud by computer, not by a lease; no ERP record changes.
  [IPC.moveComputerLease]: "Moves a write lease to a computer, from PC1: the cloud accepts it from the factory's named controller only (068), refuses it while the holder has changes unsent, and no ERP record changes.",
  [IPC.storeEntryScan]: "Carton QR flow: multi-writer by the owner's decision (docs/37 W.1).",
  [IPC.processScan]: "Carton QR production scan: on the carton QR hold in this release (CARTON_QR_HOLD_CHANNELS); its lease is decided when QR resumes.",
  [IPC.receiveProduction]: "Carton QR receiving: on the carton QR hold in this release; its lease is decided when QR resumes.",
  [IPC.dispatchScan]: "Carton QR dispatch scan: on the carton QR hold in this release; its lease is decided when QR resumes.",
  [IPC.storeExitScan]: "Carton QR flow: multi-writer.",
  [IPC.storeReceivingSession]: "Starts a carton store-in session: a carton flow, multi-writer.",
  [IPC.storeMoveOutSession]: "Starts a carton move-out session: a carton flow, multi-writer.",
  [IPC.machineProgramCartonIn]: "Carton QR flow: multi-writer.",
  [IPC.printMachineProgramCartons]: "Carton labels: multi-writer.",
  [IPC.convertMachineProgramCartonsToB]: "Carton labels: multi-writer.",
  [IPC.convertMachineProgramUpperCartonsToB]: "Carton labels: multi-writer.",
  [IPC.deleteMachineProgram]:
    "Machine programs are leased in Milestone 2, with their creation and edits. Deleting one only marks the program CANCELLED: no stock moves.",
  [IPC.saveProductImage]: "A picture file in this computer's own folder. Pictures do not travel (docs/43), and nothing about the product changes.",
  [IPC.createItemRemovalRequest]: "A request only: approvals are leased in Milestone 2. Approving it is leased.",
  [IPC.createCategoryRemovalRequest]: "A request only: approvals are leased in Milestone 2. Approving it is leased.",
  [IPC.createStockCorrectionRequest]: "A request only: approvals are leased in Milestone 2. Approving it is leased.",
};

/** The domains this version enforces: every domain some channel above needs. */
/** The leases a Stock Transfer's steps are checked against inside their handlers (ipc/stockTransfers.ts, docs/65). */
const TRANSFER_LEASES: readonly LeaseDomain[] = [LEASE_DOMAIN.CARTON_STOCK, LEASE_DOMAIN.SHOWROOM_STOCK];

export const ENFORCED_LEASE_DOMAINS: readonly LeaseDomain[] = [...new Set([...Object.values(LEASED_CHANNELS).flat(), ...TRANSFER_LEASES])];

/** The leases a channel needs, or none. */
export const leasesFor = (channel: string): readonly LeaseDomain[] => LEASED_CHANNELS[channel] ?? [];
