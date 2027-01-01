// The write domains of the single-writer model (docs/37 section W, owner decision 2026-10-23).
//
// One computer holds each domain's write lease and every other computer reads it. Carton and QR
// IDENTITY flows are deliberately absent: they stay multi-writer, because their identities are
// deduplicated by construction. The carton stock FIGURE is not an identity, and is leased (docs/42).
//
// Must match the rows cloud migrations 011, 026, 035, 042 and 072 seed into lease_domains. cloudSchema.test.ts checks it.

export const LEASE_DOMAIN = {
  RAW_MATERIAL_STORE: "RAW_MATERIAL_STORE",
  MASTER_DATA: "MASTER_DATA",
  /** One domain, not two: a bill is locked to its gatepass. */
  SALES_DISPATCH: "SALES_DISPATCH",
  /** Also says where the vouchers are, so party ledger balances show only there. */
  ACCOUNTS: "ACCOUNTS",
  MACHINE_PROGRAMS: "MACHINE_PROGRAMS",
  APPROVALS: "APPROVALS",
  /**
   * Every movement of the carton figure: Manual Production and its voids, gatepass issues and their
   * cancels (docs/42 section 6, cloud 026). One writer, so no two computers can take the same cartons
   * out, and Manual Production's machine-day program and contractor ledger are never split.
   */
  CARTON_STOCK: "CARTON_STOCK",
  /**
   * Parties and party groups (docs/51, cloud 035, docs/55): held by the accounts computer (PC1), which manages every
   * customer, supplier and contractor. The store computer never holds it. Taken out of MASTER_DATA, which keeps
   * products, sizes, machines, groups and colours.
   */
  PARTIES: "PARTIES",
  /**
   * Customer orders (owner, 24 Nov 2026; cloud 042, docs/52): held by the boss's computer, PC3, so orders are entered
   * there while gatepasses and bills stay on PC1. Taken out of SALES_DISPATCH. A gatepass's allocation against the
   * orders stays SALES_DISPATCH, written by the gatepass's own computer: it only ever writes allocation rows, never an
   * order, so the two computers never write the same record.
   */
  ORDERS: "ORDERS",
  /**
   * The Pictures page (owner, 21 Dec 2026: "make picture lease separate, I want it on another computer, not PC4";
   * cloud 066): taken out of MASTER_DATA, so pictures are added, renamed and removed on a computer of their own
   * while products, sizes, machines and colours stay with MASTER_DATA. Every computer still shows every picture.
   */
  PICTURES: "PICTURES",
  /**
   * The Salaries page (owner, 22 Dec 2026: "make salaries page separate permission lease and PC1 as writer"; cloud
   * 067): employees and their salary changes taken out of ACCOUNTS, so they are written on PC1 while cash vouchers,
   * bills and the ledgers stay with ACCOUNTS' holder.
   */
  SALARIES: "SALARIES",
  /**
   * The showroom's own carton steps (docs/65 phase 3, cloud 072): receiving what the factory sent, and sending cartons
   * back. Held by one showroom computer. Its movements are the same carton movements as the factory's, in other places.
   */
  SHOWROOM_STOCK: "SHOWROOM_STOCK",
} as const;

export type LeaseDomain = (typeof LEASE_DOMAIN)[keyof typeof LEASE_DOMAIN];
