import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEASE_DOMAIN } from "@erp/domain";
import { CARTON_QR_HOLD_CHANNELS, LEASED_CHANNELS, UNLEASED_WRITE_CHANNELS, leasesFor } from "./leaseChannels";
import { IPC } from "../shared/ipcChannels";

// EVERY CHANNEL IN A MODULE THAT WRITES A LEASED DOMAIN IS CLASSIFIED.
//
// A new write in these modules must be put in LEASED_CHANNELS or UNLEASED_WRITE_CHANNELS (with its
// reason), or listed below as a read. Otherwise this fails, so a write cannot reach a leased domain
// past the gate just because nobody thought to list it.

const IPC_DIR = path.resolve(__dirname, "ipc");

/** The modules that register through the guarded ipcMain (leaseGuard.ts). */
const GUARDED_MODULES = [
  "rawMaterials", "rawMaterialQr", "store", "parties", "machinePrograms", "upperMoveOut", "syncWaiting", "backfill",
  // Carton stock (docs/42): Manual Production and gatepasses move the carton figure.
  "manualProduction", "productionDay", "gatepass", "cartonStockAdjustments",
  // Move In vouchers (docs/49): a voucher moves the raw-material balance.
  "handVouchers",
  // Scanned receipts and Move Out sessions reversed (Edit/Delete): the same balance, the store lease.
  "storeScanReversals",
  // Customer orders (docs/52): written where gatepasses are, under the sales lease.
  "customerOrders",
  // The production-to-cash workflow (docs/43): products, bills and cash vouchers replicate.
  "products", "sales", "cash",
  // Carton QR scanning: on hold in this release; sale returns are leased to the sales holder (docs/44 §6).
  "scanning",
  // The colour list (docs/45): master data.
  "colorTranslations",
  // The historical ledger archive (docs/50): imported under the accounts lease.
  "ledgerArchive",
  "partyOpeningBalances",
  // Purchase bills (docs/54): written under the accounts lease, where supplier balances are.
  "purchases",
  // Pending Supplier Bills (13 Dec 2026): a bill made from a store delivery, under the accounts lease.
  "supplierBills",
  // Claims (docs/55): priced, posted, reversed and rejected under the accounts lease.
  "partyClaims",
  // Salaries (27 Nov 2026): an employee is written under the accounts lease.
  "salaries",
  // A customer's claim voucher (28 Nov 2026): a cash voucher of kind CLAIM, under the accounts lease.
  "claimVouchers",
  // Pictures (29 Nov 2026): added, renamed and removed under the master-data lease.
  "pictures",
  // The showroom's cash bill (docs/65 phase 4 step 4.2): saved and cancelled under the showroom's own lease.
  "showroomBills",
];

/** Channels these modules register that only read. Checked by hand, one by one. */
const READS = new Set([
  // scanning
  "findProductionReceipt", "getDispatchSession", "getItemStatus", "listDispatchHistory", "listDispatchSessions", "listProductionReceipts", "returnLookup",
  // products
  "listProducts", "getProduct", "getSaleableVariant", "listProductListEntries", "getProductImage", "saveRateList", "listProductGroups",
  "listArticleSeries", "listProductTypes", "listProductSubGroups", "listMainGroups", "listUniqueArticles", "listUniqueSizesByArticle", "listUniqueColorsByArticle",
  // sales
  "listSaleReturns", "getPartyDiscountReport", "resolveProductDiscount", "resolveProductDiscountWithPrice", "findSaleVoucherByGatepass", "getSaleVoucher", "listSaleVouchers",
  "findSaleVoucherByRequest",
  // showroomBills
  "listShowroomBills", "getShowroomDay", "getShowroomBill", "listShowroomParties",
  "listShowroomStock", "getShowroomBillByNumber", "getShowroomWorth",
  // cash
  "getNextCashVoucherNumber", "getCashVoucher", "getCashVoucherByNumber", "listCashVouchers", "getCustomerLedgerWithCash",
  "findCashVoucherByRequest",
  // gatepass
  "findGatepassByRequest",
  // rawMaterials
  "listInventoryUnits", "listWorkSections", "listRawMaterialMovementConfig", "getRawMaterialSetupTemplate",
  "listInventoryUnitConversions", "listInventoryCategories", "inventoryFieldOptionUsage", "inventoryItemDeleteBlockers",
  "listInventoryItems", "getInventoryImportColumns", "previewCategoryMove", "previewInventoryItemMove",
  "getInventoryItemUnitLadder", "listInventoryItemUnitLadders", "itemRemovalBlockers", "inventoryItemColourSiblings",
  "listUnitLadderPresets", "categoryRemovalBlockers", "listRemovalRequestsForTarget", "listStockCorrectionRequests",
  "listStockCorrectionRequestsForItem", "listInventoryStockEvents", "queryInventoryStock", "listKindStock", "listKindStockSheet", "listUpperStockMatrix",
  // rawMaterialQr
  "rawMaterialQrBatchDeleteBlockers", "listRawMaterialQrBatches", "listRawMaterialQrsForBatch", "getRawMaterialQrLabel",
  "getRawMaterialQrSequenceState",
  // store
  "getOpenRawMaterialReceivingSession", "getRawMaterialReceivingSessionSummary", "listRawMaterialReceivingSessions",
  "getRawMaterialIssueSessionSummary", "getOpenRawMaterialIssueSession", "listRawMaterialIssueSessions", "openMachineProgramStoreOut", "machineProgramStoreOutCheckScan",
  "listMachineProgramIssueBatches", "listMachineProgramCartonPackets", "getMachineProgramReconciliation",
  "listMachineProgramDanaOptions", "listMachineProgramDanaIssues", "getRawMaterialHandMoveOptions",
  "storeReceivingSessionSummary", "storeMoveOutSessionSummary", "getStoreDailyReport",
  // parties
  "listPartyGroups", "listParties", "getParty", "getNextPartyCode", "getNextProductCode", "getCurrentPartyBalance",
  "getCustomerLedger", "listCustomerBalances", "listCities",
  // machinePrograms
  "listMachines", "listMachineProgramDana", "listMachineDayPrograms", "listCartonProgramBatches", "listReconcilablePrograms",
  "listOpenMachinePrograms",
  // upperMoveOut
  "listUpperStock",
  // colorTranslations
  "listColorTranslations",
  // cartonStockAdjustments
  "getCartonAdjustmentArticle", "listCartonStockAdjustments",
  // handVouchers
  "getHandVoucher",
  // ledgerArchive: a preview writes nothing; opening a kept PDF only reads it
  "previewLedgerArchive", "getLedgerArchive", "openLedgerArchiveSource", "getLedgerArchiveBatch",
  // partyOpeningBalances: reading a position or the reconciliation writes nothing
  "getPartyOpeningBalance", "getLedgerReconciliation", "previewBulkOpeningBalances",
  // purchases: the next number is read, not taken; the ledger and balances only read
  "getNextPurchaseVoucherNumber", "getPurchaseVoucher", "listPurchaseVouchers", "getSupplierLedger", "listSupplierBalances",
  // supplierBills: the pending deliveries and one delivery only read
  "listPendingSupplierBills", "getSupplierBillSource",
  // partyClaims: the requests and their history only read
  "listPartyClaimRequests", "getPartyClaimRequest",
  // salaries
  "listEmployees", "getEmployee", "getSalariesAccess",
  // claimVouchers: the sizes, a line's prices and a saved claim only read
  "listClaimArticleSizes", "getClaimPrices", "getClaimVoucher", "getClaimVoucherByNumber", "getClaimVoucherBeside", "listClaimVouchers",
  // pictures: the list and a picture's file only read
  "listPictures", "getPictureImage", "listPictureArticles", "getPictureArticleInfo",
  // customerOrders
  "getCustomerOrder", "getCustomerOrderArticle", "listPendingOrderParties", "listPendingOrderLines",
  // manualProduction
  "getCartonStockReconciliation", "getCartonStockMatrix", "getBStock",
  // syncWaiting
  "getSyncWaiting", "getFactorySyncHealth", "getConnectedComputers", "getHiddenScreens", "getOwnSite",
  // backfill
  "getBackfillPlan",
  // manualProduction
  "listManualProduction",
  // productionDay
  "getProductionDay", "getProductionDayMark", "getManualProductionArticle",
  // gatepass
  "listGatepassStock", "listGatepassStoreStock", "getGatepass", "getGatepassByNumber", "countGatepassesByStage",
  "getGatepassJourney", "getGatepassDeliveryProof", "getGatepassScanProgress", "listGatepasses", "getGatepassDispatchDay",
]);

const channelValue = (name: string): string => {
  const value = (IPC as Readonly<Record<string, string>>)[name];
  if (value === undefined) throw new Error(`IPC.${name} does not exist`);
  return value;
};

/** The IPC.<name> channels a module registers, through ipcMain.handle or its read/write helpers. */
function registeredIn(module: string): string[] {
  const source = fs.readFileSync(path.join(IPC_DIR, `${module}.ts`), "utf8").replace(/\s+/g, " ");
  return [...source.matchAll(/(?:ipcMain\.handle|write|read(?:<[^>]*>)?)\(\s*IPC\.([A-Za-z]+)/g)].map((match) => match[1] ?? "");
}

describe("lease classification", () => {
  it("records sale returns only on the computer holding the sales lease, and holds them while carton QR is on hold", () => {
    expect(leasesFor(IPC.returnScan)).toEqual(["SALES_DISPATCH"]);
    expect(CARTON_QR_HOLD_CHANNELS.has(IPC.returnScan)).toBe(true);
  });

  it("classifies every channel the guarded modules register", () => {
    const unclassified: string[] = [];
    for (const module of GUARDED_MODULES) {
      for (const name of registeredIn(module)) {
        const channel = channelValue(name);
        const known = channel in LEASED_CHANNELS || channel in UNLEASED_WRITE_CHANNELS || READS.has(name);
        if (!known) unclassified.push(`${module}: IPC.${name}`);
      }
    }
    expect(unclassified).toEqual([]);
  });

  it("registers every leased channel through the guarded ipcMain, never Electron's", () => {
    const guarded = new Set(GUARDED_MODULES.flatMap((module) => registeredIn(module).map(channelValue)));
    for (const channel of Object.keys(LEASED_CHANNELS)) {
      expect(guarded.has(channel), `${channel} is leased but registered outside the guarded modules`).toBe(true);
    }
    for (const module of GUARDED_MODULES) {
      const source = fs.readFileSync(path.join(IPC_DIR, `${module}.ts`), "utf8");
      expect(source, `${module} must take ipcMain from the lease guard`).toMatch(/import \{ ipcMain \} from "\.\.\/leaseGuard";/);
      expect(source).not.toMatch(/import \{[^}]*\bipcMain\b[^}]*\} from "electron"/);
    }
  });

  it("no module outside the guarded ones registers a leased channel", () => {
    const others = fs.readdirSync(IPC_DIR)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => file.replace(/\.ts$/, ""))
      .filter((module) => !GUARDED_MODULES.includes(module));
    for (const module of others) {
      for (const name of registeredIn(module)) {
        const channel = (IPC as Readonly<Record<string, string>>)[name];
        if (channel === undefined) continue;
        expect(leasesFor(channel), `${module} registers ${name}, which is leased`).toEqual([]);
      }
    }
  });

  it("materials are the store's with their stock; parties their own; general master data stays MASTER_DATA; the backfill needs both", () => {
    // Cloud 031 (docs/47): a material, its category and units travel under the store's lease, so a write that rewrites
    // a material's stock history is one lease, the store's.
    for (const channel of [IPC.createInventoryItem, IPC.createInventoryCategory, IPC.createInventoryUnit, IPC.saveUnitLadderPreset,
      IPC.importInventoryItems, IPC.removeInventoryItemForGood, IPC.correctInventoryItemUnit, IPC.reviewRemovalRequest, IPC.completeMachineProgramProduction]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.RAW_MATERIAL_STORE]);
    }
    for (const channel of [IPC.createMachine, IPC.createProductGroup, IPC.createMainGroup]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.MASTER_DATA]);
    }
    expect([...leasesFor(IPC.runBackfill)].sort()).toEqual([LEASE_DOMAIN.MASTER_DATA, LEASE_DOMAIN.RAW_MATERIAL_STORE]);
    expect(leasesFor(IPC.generateRawMaterialQrBatch)).toEqual([LEASE_DOMAIN.RAW_MATERIAL_STORE]);
    // Cloud 035 (docs/51): parties and their groups are written under their own lease, held by the store computer.
    for (const channel of [IPC.createParty, IPC.addPartiesFromList, IPC.updateParty, IPC.deleteParty, IPC.createPartyGroup]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.PARTIES]);
    }
    expect(leasesFor(IPC.storeEntryScan)).toEqual([]);
  });

  it("the domains that replicate are enforced, and the two that do not yet are not", () => {
    const domains = new Set(Object.values(LEASED_CHANNELS).flat());
    expect([...domains].sort()).toEqual([LEASE_DOMAIN.ACCOUNTS, LEASE_DOMAIN.CARTON_STOCK, LEASE_DOMAIN.MASTER_DATA, LEASE_DOMAIN.ORDERS, LEASE_DOMAIN.PARTIES, LEASE_DOMAIN.PICTURES, LEASE_DOMAIN.RAW_MATERIAL_STORE, LEASE_DOMAIN.SALARIES, LEASE_DOMAIN.SALES_DISPATCH, LEASE_DOMAIN.SHOWROOM_STOCK]);
  });

  // Owner, 22 Dec 2026 (cloud 067): salaries are written under their own lease, so PC1 writes them while PC4 keeps ACCOUNTS.
  it("employees and salary increments are written under their own lease, apart from the accounts (cloud 067)", () => {
    for (const channel of [IPC.createEmployee, IPC.incrementEmployeeSalary, IPC.fireEmployee, IPC.updateEmployee, IPC.deleteEmployee]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.SALARIES]);
    }
  });

  // Owner, 21 Dec 2026 (cloud 066): pictures are written under their own lease, so another computer than PC4 can hold them.
  it("pictures are written under their own lease, apart from Product Master (cloud 066)", () => {
    for (const channel of [IPC.addPicture, IPC.renamePicture, IPC.removePicture, IPC.setPictureArticle, IPC.setPictureThumbnail]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.PICTURES]);
    }
  });

  it("a showroom cash bill is saved and cancelled only by the showroom's lease holder (docs/65 phase 4)", () => {
    for (const channel of [IPC.saveShowroomBill, IPC.editShowroomBill, IPC.cancelShowroomBill, IPC.receiveShowroomPayment, IPC.reverseShowroomPayment, IPC.closeShowroomDay, IPC.reopenShowroomDay]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.SHOWROOM_STOCK]);
    }
  });

  it("a claim is posted, rejected and reversed only by the accounts holder, and the store can only ask, in closing a program (docs/55)", () => {
    for (const channel of [IPC.postPartyClaim, IPC.rejectPartyClaimRequest, IPC.reversePartyClaim]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.ACCOUNTS]);
    }
    expect(leasesFor(IPC.completeMachineProgramProduction)).toEqual([LEASE_DOMAIN.RAW_MATERIAL_STORE]);
  });

  // Owner, 24 Nov 2026 (cloud 042): orders are entered on the boss's computer, PC3, under their own lease; gatepasses,
  // which allocate against them, stay under carton stock and sales on PC1.
  it("customer orders are written under their own lease, apart from gatepasses (cloud 042)", () => {
    for (const channel of [IPC.saveCustomerOrder, IPC.editCustomerOrder, IPC.cancelCustomerOrder]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.ORDERS]);
    }
    expect(leasesFor(IPC.createGatepass)).not.toContain(LEASE_DOMAIN.ORDERS);
  });

  it("parties are written under their own lease, and gatepasses under carton stock and sales together (docs/55)", () => {
    for (const channel of [IPC.createParty, IPC.addPartiesFromList, IPC.updateParty, IPC.deleteParty, IPC.createPartyGroup]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.PARTIES]);
    }
    for (const channel of [IPC.createGatepass, IPC.cancelGatepass]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.CARTON_STOCK, LEASE_DOMAIN.SALES_DISPATCH]);
    }
  });

  it("the production-to-cash workflow writes only under the lease of what it writes (docs/43)", () => {
    for (const channel of [IPC.createSaleVoucher, IPC.enterGatepassBill, IPC.updateSaleVoucher]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.SALES_DISPATCH]);
    }
    // A B bill takes B cartons out (local 143, owner 29 Dec 2026): what writes its lines, or deletes it, moves the carton figure too.
    for (const channel of [IPC.createManualSaleVoucher, IPC.addVoucherLineItem, IPC.updateVoucherLineItem, IPC.deleteVoucherLineItem, IPC.deleteSaleVoucher]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.CARTON_STOCK, LEASE_DOMAIN.SALES_DISPATCH]);
    }
    for (const channel of [IPC.createCashVoucher, IPC.updateCashVoucher, IPC.deleteCashVoucher]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.ACCOUNTS]);
    }
    for (const channel of [IPC.createProduct, IPC.updateProduct, IPC.disableProduct, IPC.enableProduct]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.MASTER_DATA]);
    }
  });

  it("every movement of the carton figure needs the carton lease, and nothing else does (docs/42)", () => {
    for (const channel of [IPC.recordManualProduction, IPC.voidManualProduction, IPC.adjustCartonStock, IPC.adjustBStock, IPC.saveManualProduction, IPC.completeProductionDay, IPC.editManualProduction]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.CARTON_STOCK]);
    }
    expect(leasesFor(IPC.getProductionDay)).toEqual([]);
    expect(leasesFor(IPC.getProductionDayMark)).toEqual([]);
    expect(leasesFor(IPC.getManualProductionArticle)).toEqual([]);
    // A gatepass also needs the sales lease: it is a sales document, and it makes a bill (docs/43).
    for (const channel of [IPC.createGatepass, IPC.cancelGatepass]) {
      expect(leasesFor(channel)).toEqual([LEASE_DOMAIN.CARTON_STOCK, LEASE_DOMAIN.SALES_DISPATCH]);
    }
    expect(leasesFor(IPC.listManualProduction)).toEqual([]);
    expect(leasesFor(IPC.getCartonStockReconciliation)).toEqual([]);
    expect(leasesFor(IPC.getCartonStockMatrix)).toEqual([]);
    expect(leasesFor(IPC.getBStock)).toEqual([]);
    expect(leasesFor(IPC.listGatepassStoreStock)).toEqual([]);
  });
});
