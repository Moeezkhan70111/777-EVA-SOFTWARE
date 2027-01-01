// WHAT ONE COMPUTER SENDS ANOTHER, AND EXACTLY WHAT IS IN IT.
//
// This file is the one place the wire shape of a synchronised event is written down. It sits in
// the data layer because the data layer is what produces the events and what has to rebuild the
// rows from them — the transport (@erp/sync) reads these definitions rather than keeping a second
// copy that could drift.
//
// TWO EVENT TYPES ARE DEFINED HERE. Both are insert-only, both name every column their target row
// requires, and both are identified by an explicit aggregate type — never by a field being
// absent.
//
//   QR_MASTER           one carton QR's identity (production.ts insertProduced)
//   PRODUCTION_PRODUCED one production scan              (production.ts appendProducedEvent)
//
// NOT DEFINED HERE, and still travelling as the old catch-all PRODUCTION_EVENT: DAMAGED,
// STORE_ENTRY, STORE_EXIT, ADJUSTMENT, DISPATCH_EVENT and RETURN_EVENT. Each needs the same
// treatment — a type of its own and a payload that names every column — and until it gets one the
// receiving side refuses it outright.
//
// DERIVED VALUES ARE CARRIED, NOT RECOMPUTED. production_events.event_date and event_hour are
// worked out from the local clock when the scan is recorded, so recomputing them on a computer in
// another timezone would quietly produce a different hour. They travel as the origin wrote them.

import { LEASE_DOMAIN, RAW_MATERIAL_QR_STATUS, STOCK_EVENT_TYPE, type LeaseDomain, type StockEventType } from "@erp/domain";

/**
 * The write surface these helpers need: one prepared statement, run with bound values.
 *
 * Structural rather than node:sqlite's DatabaseSync, so the same functions work from inside a
 * transaction context here and from the transport package, which must not depend on the driver.
 */
export type SyncSqlValue = null | number | bigint | string | Uint8Array;

export interface SyncWriteStatement {
  run(...params: SyncSqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

export interface SyncWriteHandle {
  prepare(sql: string): SyncWriteStatement;
}

export const SYNC_AGGREGATE = {
  /** A carton QR's identity: which product it is, and when it was registered. */
  QR_MASTER: "QR_MASTER",
  /** One production scan, with everything production_events needs to hold it. */
  PRODUCTION_PRODUCED: "PRODUCTION_PRODUCED",
  /**
   * One product variant's identity, so a carton of it is not refused as unknown.
   *
   * Insert-only and conflict-free: article, colour and size are fixed at creation and nothing
   * edits them. Prices are deliberately NOT carried -- no contract needs them, and the cloud
   * has no use for the company's pricing.
   */
  PRODUCT_VARIANT: "PRODUCT_VARIANT",
  /** One run of raw-material packet labels: which supplier, which material, which serials. */
  RAW_MATERIAL_QR_BATCH: "RAW_MATERIAL_QR_BATCH",
  /**
   * One raw-material packet's identity: its run, its serial, and what one packet holds. The
   * packet's movement status is NOT carried -- it is derived on each computer from the packet's
   * events (docs/37 Class A, "the one trap in this class").
   */
  RAW_MATERIAL_QR: "RAW_MATERIAL_QR",
  // ── Master data: leased records, replaced whole by revision (cloud migration 013) ──
  // Each is one record and everything that belongs to it: a material with its field values and
  // unit steps, a category with its fields and their options, a unit with the conversions from it,
  // a ladder preset with its steps. masterCapture.ts maps every master table to one of these.
  PARTY_GROUP: "PARTY_GROUP",
  PARTY: "PARTY",
  INVENTORY_UNIT: "INVENTORY_UNIT",
  UNIT_LADDER_PRESET: "UNIT_LADDER_PRESET",
  INVENTORY_CATEGORY: "INVENTORY_CATEGORY",
  INVENTORY_ITEM: "INVENTORY_ITEM",
  WORK_SECTION: "WORK_SECTION",
  MACHINE: "MACHINE",
  // ── The production-to-cash workflow: leased records too, by the same rules (cloud migration 028, docs/43) ──
  MAIN_GROUP: "MAIN_GROUP",
  PRODUCT_GROUP: "PRODUCT_GROUP",
  ARTICLE_SERIES: "ARTICLE_SERIES",
  PRODUCT_TYPE: "PRODUCT_TYPE",
  PRODUCT_SUB_GROUP: "PRODUCT_SUB_GROUP",
  /** A product (article + size) with its colours, prices and contractor rates. */
  ARTICLE_SIZE: "ARTICLE_SIZE",
  /** One English colour and what the floor calls it in Urdu (local 106, cloud 029, docs/45). */
  COLOR_TRANSLATION: "COLOR_TRANSLATION",
  /** One Manual Production entry, standing on its own: it carries its contractors and rates. */
  MANUAL_PRODUCTION_ENTRY: "MANUAL_PRODUCTION_ENTRY",
  /** A gatepass with its lines. */
  GATEPASS: "GATEPASS",
  /** A bill with its lines. A customer's debit is computed from it, never stored apart. */
  SALE_VOUCHER: "SALE_VOUCHER",
  /** A cash voucher with its lines. A payment's credit is computed from it, never stored apart. */
  CASH_VOUCHER: "CASH_VOUCHER",
  /** An Opening Stock or Stock Adjustment document with its lines (local 107, cloud 030, docs/46). Its cartons move by
   * CARTON_ADJUST_IN and CARTON_ADJUST_OUT movements, which travel as CARTON_STOCK_EVENT. */
  CARTON_STOCK_ADJUSTMENT: "CARTON_STOCK_ADJUSTMENT",
  /** A business day whose production was marked complete (local 109, cloud 032, docs/48). It moves no stock. */
  PRODUCTION_DAY: "PRODUCTION_DAY",
  /** A store hand voucher with its lines (local 110, cloud 033, docs/49): raw material moved in (SIV-) or out (SOV-)
   * without labels. Its lines move stock by hand-move movements, which travel as STOCK_EVENT. Edited or deleted on its own day only. */
  STORE_HAND_VOUCHER: "STORE_HAND_VOUCHER",
  /** A customer's statement from the previous accounting software, with its rows, kept as printed (local 111, cloud 034,
   * docs/50). An archive, never accounting: no balance, cash book, stock figure or report is worked out from it. */
  LEDGER_ARCHIVE_STATEMENT: "LEDGER_ARCHIVE_STATEMENT",
  /** One page of an archived statement's rows, up to LEDGER_ARCHIVE_PAGE_ROWS of them (local 117, cloud 041, docs/50).
   * The statement travels as its header alone, its rows as pages: one whole statement could be over the cloud's
   * 256 KB a record. A receiver shows a statement only once every page of it has arrived. */
  LEDGER_ARCHIVE_ENTRY_PAGE: "LEDGER_ARCHIVE_ENTRY_PAGE",
  /** A customer's or supplier's opening balance carried in from the previous accounting software, with every posting
   * and reversal that led to it (local 113, cloud 037, docs/53). Counts in the party's live balance, and nothing else. */
  PARTY_OPENING_BALANCE: "PARTY_OPENING_BALANCE",
  /** A supplier's purchase bill with its lines (local 115, cloud 038, docs/54). Read only by the supplier ledger and
   * balances: it moves no stock, cash or production anywhere. */
  PURCHASE_VOUCHER: "PURCHASE_VOUCHER",
  /** What the store asks to be claimed when a program closes short: pairs, material, party, reason, and the program's
   * code (local 116, cloud 039, docs/55). It carries no money and moves no balance, stock or cash anywhere. */
  PARTY_CLAIM_REQUEST: "PARTY_CLAIM_REQUEST",
  /** A claim Accounts priced and posted, or reversed (local 116, cloud 039, docs/55). A POSTED one is a deduction on
   * the party's ledger. It moves no stock, cash or production anywhere. */
  PARTY_CLAIM: "PARTY_CLAIM",
  /** Accounts' answer that nothing is claimed for a request, with why (local 116, cloud 039, docs/55). */
  PARTY_CLAIM_REJECTION: "PARTY_CLAIM_REJECTION",
  /** One carton a customer sent back, credited at its own bill line's rate (local 116, cloud 040, docs/55). Read by the
   * customer's ledger and balance only: the carton itself is received by the store as before. */
  SALE_RETURN: "SALE_RETURN",
  /** A customer order with its lines (local 112, cloud 036, docs/52). It moves no stock, money or ledger. */
  CUSTOMER_ORDER: "CUSTOMER_ORDER",
  /** What one gatepass was counted against on customer orders, with its lines (local 112, cloud 036, docs/52). Written
   * by the gatepass's own transaction and reversed by its cancel. It moves no stock, money or ledger. */
  GATEPASS_ORDER_ALLOCATION: "GATEPASS_ORDER_ALLOCATION",
  /** A new colour asked for an article from Enter Orders on the orders computer (local 121, cloud 043). The computer that
   * writes Product Master adds it on arrival, by itself (articleColorRequests.ts). It moves no stock, money or ledger. */
  ARTICLE_COLOR_REQUEST: "ARTICLE_COLOR_REQUEST",
  /** One employee and their monthly salary (Salaries page, local 124, cloud 044). It moves no stock, cash or ledger. */
  EMPLOYEE: "EMPLOYEE",
  /** One picture of the Pictures page (local 128, cloud 045): its name, kind and where its file is in the cloud's picture
   * store. The file itself is uploaded and downloaded beside the record (pictureFiles in the desktop). */
  PICTURE: "PICTURE",
  /** One Raw Material Input session (RMI-) with the packets it received for the first time (local 138, cloud 060): written
   * by the store, read by Pending Supplier Bills on the accounts computer. It moves no stock (the stock events do). */
  RAW_MATERIAL_RECEIVING_SESSION: "RAW_MATERIAL_RECEIVING_SESSION",
  /**
   * One raw-material stock movement, as stored, with the change it made to its material's balance
   * (balanceDelta). Append-only: captured when inserted (masterCapture.ts, EVENT_CAPTURE), applied
   * on arrival by adding balanceDelta, never by re-deriving a sign (cloud migration 015).
   */
  STOCK_EVENT: "STOCK_EVENT",
  /**
   * One movement of the carton figure -- Manual Production, its void, a gatepass, its cancel -- with
   * the change it made (balanceDelta). Append-only, captured when inserted, applied on arrival by
   * moving both projections by balanceDelta (cartonStock.ts, cloud migration 026, docs/42).
   */
  CARTON_STOCK_EVENT: "CARTON_STOCK_EVENT",
  /**
   * A carton movement the SHOWROOM writes (docs/65 phase 3): receiving a transfer, or sending cartons back. The same
   * movement as CARTON_STOCK_EVENT, under the showroom's lease. The cloud stores it with every other carton movement and
   * sends it down as CARTON_STOCK_EVENT (cloud 072), so a receiver has one kind of movement to apply.
   */
  SHOWROOM_STOCK_EVENT: "SHOWROOM_STOCK_EVENT",
  /** A Stock Transfer the factory sent to the showroom, with its lines (local 145, cloud 072, docs/65). Its cartons move by
   * transfer movements; what was received and how a short was settled are read from them. */
  STOCK_TRANSFER: "STOCK_TRANSFER",
  /** The same document, sent by the showroom back to the factory: written under the showroom's lease. */
  STOCK_RETURN: "STOCK_RETURN",
  /** A showroom cash bill with its lines and items (local 146, docs/65 phase 4). Its cartons leave the showroom by
   * SHOWROOM_SALE movements, which travel as SHOWROOM_STOCK_EVENT. Written only by the showroom, under its lease. */
  SHOWROOM_BILL: "SHOWROOM_BILL",
  /** The showroom's day closed (local 146): the cash counted against the cash its payments say is there. Written only by
   * the showroom, under its lease. */
  SHOWROOM_DAY_CLOSE: "SHOWROOM_DAY_CLOSE",
  /** An online showroom payment confirmed (local 146, owner 18 Dec 2026): on the showroom's computer, under its lease ... */
  SHOWROOM_PAYMENT_CONFIRM: "SHOWROOM_PAYMENT_CONFIRM",
  /** ... or at the factory, by PC1, under the accounts lease. The same row, named by the payment. */
  OFFICE_PAYMENT_CONFIRM: "OFFICE_PAYMENT_CONFIRM",
  // ── Accounts: written only by the cloud (migrations 020, 021), received by every PC ──
  // Never captured or pushed from a PC. Each is a whole snapshot at a revision (accounts.ts).
  PERSON: "PERSON",
  ACCOUNT_ROLE: "ACCOUNT_ROLE",
  PERMISSION_REQUEST: "PERMISSION_REQUEST",
} as const;

export type SyncAggregateType = (typeof SYNC_AGGREGATE)[keyof typeof SYNC_AGGREGATE];

// The lease domains live in @erp/domain (leases.ts): one definition, re-exported here.
export { LEASE_DOMAIN, type LeaseDomain };

/**
 * The lease each leased event type is written under. A type that is not here is not leased --
 * carton flows -- and is queued without an epoch.
 *
 * enqueueSyncEvent stamps a leased event with this computer's cached epoch for its domain, in the
 * same insert, so no caller can forget it. The cloud accepts the event only while that epoch is
 * still this computer's lease (cloud migrations 011 and 012).
 */
export const LEASED_AGGREGATE_DOMAIN: Readonly<Partial<Record<SyncAggregateType, LeaseDomain>>> = {
  [SYNC_AGGREGATE.RAW_MATERIAL_QR_BATCH]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.RAW_MATERIAL_QR]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  // Parties and their groups have their own lease (cloud 035, docs/51, docs/55), held by the accounts computer (PC1),
  // which manages every customer, supplier and contractor. Products, sizes, machines and colours stay with MASTER_DATA.
  [SYNC_AGGREGATE.PARTY_GROUP]: LEASE_DOMAIN.PARTIES,
  [SYNC_AGGREGATE.PARTY]: LEASE_DOMAIN.PARTIES,
  // The raw-material taxonomy travels with the stock it describes, under the store's lease (cloud 031, docs/47): the
  // store computer adds its materials while general master data is written on the office computer.
  [SYNC_AGGREGATE.INVENTORY_UNIT]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.UNIT_LADDER_PRESET]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.INVENTORY_CATEGORY]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.INVENTORY_ITEM]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.WORK_SECTION]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.MACHINE]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.STOCK_EVENT]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.CARTON_STOCK_EVENT]: LEASE_DOMAIN.CARTON_STOCK,
  [SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT]: LEASE_DOMAIN.SHOWROOM_STOCK,
  [SYNC_AGGREGATE.STOCK_TRANSFER]: LEASE_DOMAIN.CARTON_STOCK,
  [SYNC_AGGREGATE.STOCK_RETURN]: LEASE_DOMAIN.SHOWROOM_STOCK,
  [SYNC_AGGREGATE.SHOWROOM_BILL]: LEASE_DOMAIN.SHOWROOM_STOCK,
  [SYNC_AGGREGATE.SHOWROOM_DAY_CLOSE]: LEASE_DOMAIN.SHOWROOM_STOCK,
  [SYNC_AGGREGATE.SHOWROOM_PAYMENT_CONFIRM]: LEASE_DOMAIN.SHOWROOM_STOCK,
  [SYNC_AGGREGATE.OFFICE_PAYMENT_CONFIRM]: LEASE_DOMAIN.ACCOUNTS,
  [SYNC_AGGREGATE.MAIN_GROUP]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.PRODUCT_GROUP]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.ARTICLE_SERIES]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.PRODUCT_TYPE]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.PRODUCT_SUB_GROUP]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.ARTICLE_SIZE]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.COLOR_TRANSLATION]: LEASE_DOMAIN.MASTER_DATA,
  [SYNC_AGGREGATE.MANUAL_PRODUCTION_ENTRY]: LEASE_DOMAIN.CARTON_STOCK,
  [SYNC_AGGREGATE.CARTON_STOCK_ADJUSTMENT]: LEASE_DOMAIN.CARTON_STOCK,
  [SYNC_AGGREGATE.PRODUCTION_DAY]: LEASE_DOMAIN.CARTON_STOCK,
  [SYNC_AGGREGATE.STORE_HAND_VOUCHER]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.GATEPASS]: LEASE_DOMAIN.SALES_DISPATCH,
  [SYNC_AGGREGATE.SALE_VOUCHER]: LEASE_DOMAIN.SALES_DISPATCH,
  // Orders have their own lease since 24 Nov 2026 (cloud 042): entered on the boss's computer, PC3. A gatepass's
  // allocation against them stays with the gatepass, under SALES_DISPATCH (docs/52).
  [SYNC_AGGREGATE.CUSTOMER_ORDER]: LEASE_DOMAIN.ORDERS,
  [SYNC_AGGREGATE.GATEPASS_ORDER_ALLOCATION]: LEASE_DOMAIN.SALES_DISPATCH,
  // Asked where orders are entered (owner, 27 Nov 2026: the boss's computer adds colours in Enter Orders), and added to
  // Product Master by the computer that writes it.
  [SYNC_AGGREGATE.ARTICLE_COLOR_REQUEST]: LEASE_DOMAIN.ORDERS,
  // Salaries were accounts work, written where cash vouchers are (owner, 27 Nov 2026); their own lease since 22 Dec 2026
  // (cloud 067), so PC1 writes them while another computer holds ACCOUNTS.
  [SYNC_AGGREGATE.EMPLOYEE]: LEASE_DOMAIN.SALARIES,
  // Added where Product Master is written (owner, 29 Nov 2026: the Pictures page), and seen everywhere.
  // Its own lease since 21 Dec 2026 (cloud 066): pictures may be written on another computer than products.
  [SYNC_AGGREGATE.PICTURE]: LEASE_DOMAIN.PICTURES,
  // Received where the store is, like its hand vouchers, and billed where the accounts are (Pending Supplier Bills).
  [SYNC_AGGREGATE.RAW_MATERIAL_RECEIVING_SESSION]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  [SYNC_AGGREGATE.CASH_VOUCHER]: LEASE_DOMAIN.ACCOUNTS,
  // Imported on the computer that writes cash vouchers: the archive belongs to the accounts, not to master data.
  [SYNC_AGGREGATE.LEDGER_ARCHIVE_STATEMENT]: LEASE_DOMAIN.ACCOUNTS,
  [SYNC_AGGREGATE.LEDGER_ARCHIVE_ENTRY_PAGE]: LEASE_DOMAIN.ACCOUNTS,
  // Posted where cash vouchers are written: it is the accounts' starting position for a party.
  [SYNC_AGGREGATE.PARTY_OPENING_BALANCE]: LEASE_DOMAIN.ACCOUNTS,
  // Written where cash vouchers are, so the supplier balances there hold every bill and every payment (docs/54).
  [SYNC_AGGREGATE.PURCHASE_VOUCHER]: LEASE_DOMAIN.ACCOUNTS,
  // A claim request is written by closing a program, on the store computer, under the store's lease (docs/55).
  [SYNC_AGGREGATE.PARTY_CLAIM_REQUEST]: LEASE_DOMAIN.RAW_MATERIAL_STORE,
  // Pricing, posting, reversing and rejecting claims is accounts work, on the accounts computer (docs/55).
  [SYNC_AGGREGATE.PARTY_CLAIM]: LEASE_DOMAIN.ACCOUNTS,
  [SYNC_AGGREGATE.PARTY_CLAIM_REJECTION]: LEASE_DOMAIN.ACCOUNTS,
  // A return credits the customer: recorded where bills are, under the sales lease (docs/55).
  [SYNC_AGGREGATE.SALE_RETURN]: LEASE_DOMAIN.SALES_DISPATCH,
};

/** The lease an event type is written under, or null when it is not leased. */
export const leaseDomainOf = (aggregateType: string): LeaseDomain | null =>
  (LEASED_AGGREGATE_DOMAIN as Readonly<Record<string, LeaseDomain | undefined>>)[aggregateType] ?? null;

/** What reading this computer's held lease needs: one query. */
export interface LeaseReadHandle {
  prepare(sql: string): { all(...params: unknown[]): unknown[] };
}

/**
 * The epoch of `domain`'s lease when THIS computer holds it, or null.
 *
 * The cache (sync_domain_leases) holds every domain's lease, whoever holds it -- and a domain no
 * computer has ever been granted sits there with epoch 0 and no holder. Work stamped with any of
 * those is refused by the cloud, NOT_LEASE_HOLDER, into the dead letters. So a deliberate act of
 * sending (the backfill, Send Again) asks this, not merely whether a row exists: the holder must be
 * this computer's own device id (app_settings device.id), at an epoch actually granted.
 */
export function heldLeaseEpoch(db: LeaseReadHandle, domain: LeaseDomain): number | null {
  const row = db
    .prepare(
      `SELECT l.epoch FROM sync_domain_leases l
        WHERE l.domain = ? AND l.epoch > 0
          AND l.holder_device_id = (SELECT setting_value FROM app_settings WHERE setting_key = 'device.id')`
    )
    .all(domain)[0] as { epoch?: unknown } | undefined;
  return row === undefined ? null : Number(row.epoch);
}

/** One identity per QR, for all time. */
export const qrMasterDedupeKey = (qrId: string): string => `${SYNC_AGGREGATE.QR_MASTER}:${qrId}`;
/** One identity per variant, for all time. */
export const productVariantDedupeKey = (variantId: string): string =>
  `${SYNC_AGGREGATE.PRODUCT_VARIANT}:${variantId}`;
/** One per production event id. */
export const productionProducedDedupeKey = (eventId: string): string =>
  `${SYNC_AGGREGATE.PRODUCTION_PRODUCED}:${eventId}`;
/** One per label run. */
export const rawMaterialQrBatchDedupeKey = (batchId: string): string =>
  `${SYNC_AGGREGATE.RAW_MATERIAL_QR_BATCH}:${batchId}`;
/** One identity per packet, for all time. */
export const rawMaterialQrDedupeKey = (qrId: string): string => `${SYNC_AGGREGATE.RAW_MATERIAL_QR}:${qrId}`;
/** One per stock event id: an event is sent once and never revised. */
export const stockEventDedupeKey = (eventId: string): string => `${SYNC_AGGREGATE.STOCK_EVENT}:${eventId}`;

// ─── QR_MASTER ──────────────────────────────────────────────────────────────

/**
 * A qr_master row is created in one place and always with the same opening state: PRODUCED, at
 * the FACTORY, no location id, no first event. Only these three facts vary, and none of them
 * changes afterwards, so there is never anything to merge.
 */
export interface QrMasterPayload {
  readonly qrId: string;
  readonly productVariantId: string;
  readonly createdAt: string;
}

/** The opening state the receiver writes. Not carried: it cannot vary, so it cannot be wrong. */
export const QR_MASTER_OPENING_STATE = {
  currentStatus: "PRODUCED",
  currentLocationType: "FACTORY",
  currentLocationId: null,
  firstEventId: null,
} as const;

// ─── PRODUCT_VARIANT ───────────────────────────────────────────────────────

/**
 * A variant's identity, and nothing else.
 *
 * No price. `status` is not carried either: a variant arrives ACTIVE, and retirement is each
 * computer's own record (a variant retired here is still a real product elsewhere). That makes
 * the payload immutable in practice, which is what lets it be insert-only.
 */
export interface ProductVariantPayload {
  readonly variantId: string;
  readonly article: string;
  readonly color: string;
  readonly size: string;
  readonly description: string | null;
  readonly createdAt: string;
}

/** Reads a PRODUCT_VARIANT payload off the wire, or returns null. Nothing is defaulted (R25). */
export function readProductVariantPayload(payload: Record<string, unknown>): ProductVariantPayload | null {
  const text = (key: string): string | null => {
    const value = payload[key];
    return typeof value === "string" && value.trim() !== "" ? value : null;
  };
  const variantId = text("variantId");
  const article = text("article");
  const color = text("color");
  const size = text("size");
  const createdAt = text("createdAt");
  if (variantId === null || article === null || color === null || size === null || createdAt === null) {
    return null;
  }
  const description = payload.description;
  return {
    variantId,
    article,
    color,
    size,
    description: typeof description === "string" && description !== "" ? description : null,
    createdAt,
  };
}

// ─── PRODUCTION_PRODUCED ────────────────────────────────────────────────────

/**
 * Every column production_events needs for a PRODUCED row, as appendProducedEvent writes it.
 *
 * `metadataJson` travels as the exact text that was stored rather than as its parts, so what the
 * receiver holds is what the origin recorded, character for character.
 */
export interface ProductionProducedPayload {
  readonly eventId: string;
  readonly qrId: string;
  readonly productVariantId: string;
  readonly occurredAt: string;
  /** Carried, not recomputed: both come from the recording computer's local clock. */
  readonly eventDate: string;
  readonly eventHour: number;
  readonly factoryId: string;
  readonly workstationId: string;
  readonly operatorId: string | null;
  readonly deviceId: string;
  readonly article: string;
  readonly color: string;
  readonly size: string;
  readonly serial: string;
  readonly metadataJson: string;
  readonly createdAt: string;
  readonly sourceApp: string;
}

// ─── Reading what arrived (R25) ─────────────────────────────────────────────
//
// Nothing off the wire is trusted. A payload missing any required fact is refused by the caller,
// never completed with a default: a production event that has lost its article or its hour is a
// broken record, not a record to patch up.

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

export function readQrMasterPayload(payload: Record<string, unknown>): QrMasterPayload | null {
  const qrId = text(payload.qrId);
  const productVariantId = text(payload.productVariantId);
  const createdAt = text(payload.createdAt);
  if (qrId === null || productVariantId === null || createdAt === null) return null;
  return { qrId, productVariantId, createdAt };
}

export function readProductionProducedPayload(
  payload: Record<string, unknown>
): ProductionProducedPayload | null {
  const required = {
    eventId: text(payload.eventId),
    qrId: text(payload.qrId),
    productVariantId: text(payload.productVariantId),
    occurredAt: text(payload.occurredAt),
    eventDate: text(payload.eventDate),
    factoryId: text(payload.factoryId),
    workstationId: text(payload.workstationId),
    deviceId: text(payload.deviceId),
    article: text(payload.article),
    color: text(payload.color),
    size: text(payload.size),
    serial: text(payload.serial),
    createdAt: text(payload.createdAt),
    sourceApp: text(payload.sourceApp),
  };
  if (Object.values(required).some((value) => value === null)) return null;

  const eventHour = payload.eventHour;
  if (typeof eventHour !== "number" || !Number.isInteger(eventHour) || eventHour < 0 || eventHour > 23) {
    return null;
  }
  // metadata_json is nullable in the table but always written, so an empty string is accepted
  // while a non-string is not.
  if (typeof payload.metadataJson !== "string") return null;
  // operator_id is a real foreign key and genuinely optional. Absent and null both mean "none".
  const operatorId = payload.operatorId === undefined || payload.operatorId === null
    ? null
    : text(payload.operatorId);
  if (payload.operatorId !== undefined && payload.operatorId !== null && operatorId === null) return null;

  return {
    eventId: required.eventId as string,
    qrId: required.qrId as string,
    productVariantId: required.productVariantId as string,
    occurredAt: required.occurredAt as string,
    eventDate: required.eventDate as string,
    eventHour,
    factoryId: required.factoryId as string,
    workstationId: required.workstationId as string,
    operatorId,
    deviceId: required.deviceId as string,
    article: required.article as string,
    color: required.color as string,
    size: required.size as string,
    serial: required.serial as string,
    metadataJson: payload.metadataJson,
    createdAt: required.createdAt as string,
    sourceApp: required.sourceApp as string,
  };
}

// ─── RAW_MATERIAL_QR_BATCH and RAW_MATERIAL_QR ──────────────────────────────

/**
 * A run of packet labels, as generateRawMaterialQrBatch writes it. Insert-only: nothing edits a
 * run after it is printed.
 */
export interface RawMaterialQrBatchPayload {
  readonly batchId: string;
  readonly partyId: string;
  readonly itemId: string;
  readonly startSequence: number;
  readonly endSequence: number;
  readonly quantity: number;
  readonly createdAt: string;
  readonly createdBy: string | null;
  readonly requestedBy: string | null;
}

/**
 * One packet's identity. `packingQuantity` is what one packet holds, in `packingUnitId`. It is
 * written once when the label is generated and never edited (correcting a material's pack changes
 * inventory_items, not the packets already printed), so it belongs to the identity. Both are
 * null only on packets printed before packing existed.
 */
export interface RawMaterialQrPayload {
  readonly qrId: string;
  readonly batchId: string;
  readonly partyId: string;
  readonly itemId: string;
  readonly sequence: number;
  readonly packingQuantity: number | null;
  readonly packingUnitId: string | null;
  readonly createdAt: string;
}

/**
 * The state a packet is printed in, which the receiver writes. Not carried: where a packet is now
 * is derived from its events on each computer, so a value shipped here could only be stale.
 */
export const RAW_MATERIAL_QR_OPENING_STATE = {
  status: RAW_MATERIAL_QR_STATUS.GENERATED,
  currentStatus: RAW_MATERIAL_QR_STATUS.GENERATED,
  currentSectionId: null,
  currentHopIndex: 0,
} as const;

const positiveInteger = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;

/** Absent and null both mean "none". Anything else must be non-empty text, or the payload is bad. */
const optionalText = (value: unknown): { ok: true; value: string | null } | { ok: false } => {
  if (value === undefined || value === null) return { ok: true, value: null };
  const read = text(value);
  return read === null ? { ok: false } : { ok: true, value: read };
};

export function readRawMaterialQrBatchPayload(payload: Record<string, unknown>): RawMaterialQrBatchPayload | null {
  const batchId = text(payload.batchId);
  const partyId = text(payload.partyId);
  const itemId = text(payload.itemId);
  const createdAt = text(payload.createdAt);
  const startSequence = positiveInteger(payload.startSequence);
  const endSequence = positiveInteger(payload.endSequence);
  const quantity = positiveInteger(payload.quantity);
  const createdBy = optionalText(payload.createdBy);
  const requestedBy = optionalText(payload.requestedBy);
  if (batchId === null || partyId === null || itemId === null || createdAt === null) return null;
  if (startSequence === null || endSequence === null || quantity === null) return null;
  if (!createdBy.ok || !requestedBy.ok) return null;
  // A run that does not add up is a broken record, not one to repair.
  if (endSequence - startSequence + 1 !== quantity) return null;
  return {
    batchId, partyId, itemId, startSequence, endSequence, quantity, createdAt,
    createdBy: createdBy.value,
    requestedBy: requestedBy.value,
  };
}

export function readRawMaterialQrPayload(payload: Record<string, unknown>): RawMaterialQrPayload | null {
  const qrId = text(payload.qrId);
  const batchId = text(payload.batchId);
  const partyId = text(payload.partyId);
  const itemId = text(payload.itemId);
  const createdAt = text(payload.createdAt);
  const sequence = positiveInteger(payload.sequence);
  const packingUnitId = optionalText(payload.packingUnitId);
  if (qrId === null || batchId === null || partyId === null || itemId === null || createdAt === null) return null;
  if (sequence === null || !packingUnitId.ok) return null;

  // Packing travels as a pair: both present, or both absent on an old packet.
  const rawQuantity = payload.packingQuantity;
  const hasQuantity = rawQuantity !== undefined && rawQuantity !== null;
  if (hasQuantity !== (packingUnitId.value !== null)) return null;
  if (hasQuantity && !(typeof rawQuantity === "number" && Number.isFinite(rawQuantity) && rawQuantity > 0)) return null;

  return {
    qrId, batchId, partyId, itemId, sequence, createdAt,
    packingQuantity: hasQuantity ? (rawQuantity as number) : null,
    packingUnitId: packingUnitId.value,
  };
}

// ─── STOCK_EVENT ────────────────────────────────────────────────────────────

/**
 * One row of inventory_stock_events as its origin stored it, and what it did to the balance.
 *
 * quantity keeps the origin's sign, whichever of the two conventions wrote it (domain
 * stockEvents.ts). balanceDelta is the origin's stockEventBalanceDelta of it: the receiver adds it
 * to the balance and never re-derives a sign. machineProgramId is the Dana issue's program, which
 * a computer without machine programs keeps aside (docs/37 W.6).
 */
export interface StockEventPayload {
  readonly eventId: string;
  readonly itemId: string;
  readonly eventType: StockEventType;
  readonly quantity: number;
  readonly unitId: string;
  readonly note: string | null;
  readonly createdBy: string | null;
  readonly createdAt: string;
  readonly partyId: string | null;
  readonly machineProgramId: string | null;
  readonly balanceDelta: number;
}

const STOCK_EVENT_TYPES: ReadonlySet<string> = new Set(Object.values(STOCK_EVENT_TYPE));

const finiteNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export function readStockEventPayload(payload: Record<string, unknown>): StockEventPayload | null {
  const eventId = text(payload.eventId);
  const itemId = text(payload.itemId);
  const unitId = text(payload.unitId);
  const createdAt = text(payload.createdAt);
  const eventType = text(payload.eventType);
  const quantity = finiteNumber(payload.quantity);
  const balanceDelta = finiteNumber(payload.balanceDelta);
  const note = optionalText(payload.note);
  const createdBy = optionalText(payload.createdBy);
  const partyId = optionalText(payload.partyId);
  const machineProgramId = optionalText(payload.machineProgramId);
  if (eventId === null || itemId === null || unitId === null || createdAt === null) return null;
  if (eventType === null || !STOCK_EVENT_TYPES.has(eventType)) return null;
  if (quantity === null || balanceDelta === null) return null;
  if (!note.ok || !createdBy.ok || !partyId.ok || !machineProgramId.ok) return null;
  // The rule decides the sign and nothing else: a delta of a different size is a broken event.
  if (Math.abs(balanceDelta) !== Math.abs(quantity)) return null;
  return {
    eventId, itemId, unitId, createdAt, quantity, balanceDelta,
    eventType: eventType as StockEventType,
    note: note.value,
    createdBy: createdBy.value,
    partyId: partyId.value,
    machineProgramId: machineProgramId.value,
  };
}

// ─── Putting an event in the outbox ─────────────────────────────────────────

export interface EnqueueInput {
  readonly outboxId: string;
  readonly aggregateType: SyncAggregateType;
  readonly aggregateId: string;
  readonly dedupeKey: string;
  readonly payload: Record<string, unknown>;
  readonly nowIso: string;
  /**
   * For a leased event: the epoch it was written under, when the caller knows it better than the
   * cache does now -- a master record is built after the fact, from a mark that recorded the epoch
   * held at the write (masterRecords.ts). Left out, the cached epoch is read in the same insert.
   */
  readonly leaseEpoch?: number;
}

/**
 * Queues one event for sending, from inside the transaction that is recording the business fact.
 *
 * Two rules, both about never harming the local write:
 *
 *   * A repeat is ignored rather than refused. dedupe_key is UNIQUE, and letting that constraint
 *     throw would fail a legitimate save for a reason that has nothing to do with the business.
 *   * NOTHING here throws. If queueing fails — a constraint nobody foresaw, a schema that has not
 *     been migrated yet — the business transaction still commits. Losing the chance to tell
 *     another computer about a carton is bad. Losing the carton is worse.
 *
 * A LEASED event is stamped with this computer's cached lease epoch for its domain, read in the
 * same insert (migration 093). The write gate has already refused the write unless this computer
 * holds that lease, so the cached epoch is its own. With no cached lease the epoch is null, and
 * the drain leaves the row for the backfill rather than sending it.
 *
 * Returns true when a row was queued. False means either a duplicate or a failure, and the caller
 * is expected to log rather than abort.
 */
export function enqueueSyncEvent(db: SyncWriteHandle, input: EnqueueInput): boolean {
  const domain = leaseDomainOf(input.aggregateType);
  try {
    const result = db
      .prepare(
        `INSERT INTO sync_outbox (
           id, aggregate_type, aggregate_id, operation, dedupe_key,
           payload_json, status, lock_token, available_at, attempts, last_error, created_at, updated_at
           ${domain === null ? "" : ", lease_epoch"}
         ) VALUES (?, ?, ?, 'INSERT', ?, ?, 'PENDING', NULL, ?, 0, NULL, ?, ?
           ${domain === null ? "" : input.leaseEpoch !== undefined ? ", ?" : ", (SELECT epoch FROM sync_domain_leases WHERE domain = ?)"})
         ON CONFLICT(dedupe_key) DO NOTHING`
      )
      .run(
        input.outboxId,
        input.aggregateType,
        input.aggregateId,
        input.dedupeKey,
        JSON.stringify(input.payload),
        input.nowIso,
        input.nowIso,
        input.nowIso,
        ...(domain === null ? [] : [input.leaseEpoch !== undefined ? input.leaseEpoch : domain])
      );
    return Number(result.changes) > 0;
  } catch {
    return false;
  }
}

/** Queues one carton QR's identity. Call inside the transaction inserting the qr_master row. */
export function enqueueQrMaster(db: SyncWriteHandle, payload: QrMasterPayload, outboxId: string): boolean {
  return enqueueSyncEvent(db, {
    outboxId,
    aggregateType: SYNC_AGGREGATE.QR_MASTER,
    aggregateId: payload.qrId,
    dedupeKey: qrMasterDedupeKey(payload.qrId),
    payload: { ...payload },
    nowIso: payload.createdAt,
  });
}

/**
 * Queues one product variant's identity. Call inside the transaction that queues a carton of it.
 *
 * Idempotent by dedupe key, so queueing it on every carton costs one row per variant for all
 * time rather than one per carton.
 */
export function enqueueProductVariant(db: SyncWriteHandle, payload: ProductVariantPayload, outboxId: string): boolean {
  return enqueueSyncEvent(db, {
    outboxId,
    aggregateType: SYNC_AGGREGATE.PRODUCT_VARIANT,
    aggregateId: payload.variantId,
    dedupeKey: productVariantDedupeKey(payload.variantId),
    payload: { ...payload },
    nowIso: payload.createdAt,
  });
}

/**
 * Queues one label run. Call inside the transaction inserting the raw_material_qr_batches row,
 * BEFORE queueing its packets: the outbox is sent in the order it was written, and a packet
 * whose run has not arrived only waits.
 */
export function enqueueRawMaterialQrBatch(
  db: SyncWriteHandle,
  payload: RawMaterialQrBatchPayload,
  outboxId: string
): boolean {
  return enqueueSyncEvent(db, {
    outboxId,
    aggregateType: SYNC_AGGREGATE.RAW_MATERIAL_QR_BATCH,
    aggregateId: payload.batchId,
    dedupeKey: rawMaterialQrBatchDedupeKey(payload.batchId),
    payload: { ...payload },
    nowIso: payload.createdAt,
  });
}

/**
 * Queues one packet's identity. Call inside the transaction inserting the raw_material_qrs row.
 *
 * Keyed by packet id. A packet id can be printed again after its run is erased, so an erase must
 * withdraw these rows before a reprint queues new ones -- see withdrawQueuedRawMaterialQrBatch.
 */
export function enqueueRawMaterialQr(db: SyncWriteHandle, payload: RawMaterialQrPayload, outboxId: string): boolean {
  return enqueueSyncEvent(db, {
    outboxId,
    aggregateType: SYNC_AGGREGATE.RAW_MATERIAL_QR,
    aggregateId: payload.qrId,
    dedupeKey: rawMaterialQrDedupeKey(payload.qrId),
    payload: { ...payload },
    nowIso: payload.createdAt,
  });
}

// ─── Taking queued events back ──────────────────────────────────────────────

/** The read-and-write surface needed to inspect queue rows before deleting them. */
export interface SyncQueueHandle {
  prepare(sql: string): {
    run(...params: SyncSqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    all(...params: SyncSqlValue[]): unknown[];
  };
}

export type WithdrawOutcome =
  /** Every queued row was still unsent, and all of them are gone. Zero means none was queued. */
  | { readonly kind: "WITHDRAWN"; readonly withdrawn: number }
  /** At least one row may already have reached the cloud. Nothing was deleted. */
  | { readonly kind: "MAY_HAVE_LEFT"; readonly rows: number };

/** Kept well under SQLite's bound-parameter limit. */
const KEYS_PER_STATEMENT = 400;

const inChunks = <T>(items: readonly T[]): T[][] => {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += KEYS_PER_STATEMENT) {
    chunks.push(items.slice(start, start + KEYS_PER_STATEMENT));
  }
  return chunks;
};

/**
 * Removes queued events for something being erased -- but only if none of them can have left this
 * computer. All or nothing.
 *
 * "CANNOT HAVE LEFT" MEANS NEVER ATTEMPTED: PENDING with no attempt of either kind. A FAILED or
 * retried row may have been delivered with only the answer lost, an IN_FLIGHT row is being sent
 * right now, and a SYNCED row is in the cloud. For any of those the erase is no longer local: other
 * computers may hold the rows, and taking the queue back would leave them holding something this
 * computer says never existed. The caller must refuse instead.
 *
 * Call inside the caller's BEGIN IMMEDIATE transaction, so the check and the delete cannot be
 * split by a sync pass leasing the same rows.
 */
export function withdrawUnsentSyncEvents(db: SyncQueueHandle, dedupeKeys: readonly string[]): WithdrawOutcome {
  const chunks = inChunks(dedupeKeys);
  let mayHaveLeft = 0;
  for (const keys of chunks) {
    const rows = db
      .prepare(
        `SELECT COUNT(*) AS n FROM sync_outbox
         WHERE dedupe_key IN (${keys.map(() => "?").join(", ")})
           AND NOT (status = 'PENDING' AND attempts = 0 AND transient_attempts = 0)`
      )
      .all(...keys) as Array<{ n: number | bigint }>;
    mayHaveLeft += Number(rows[0]?.n ?? 0);
  }
  if (mayHaveLeft > 0) return { kind: "MAY_HAVE_LEFT", rows: mayHaveLeft };

  let withdrawn = 0;
  for (const keys of chunks) {
    const result = db
      .prepare(`DELETE FROM sync_outbox WHERE dedupe_key IN (${keys.map(() => "?").join(", ")})`)
      .run(...keys);
    withdrawn += Number(result.changes);
  }
  return { kind: "WITHDRAWN", withdrawn };
}

/** The queued events of one label run: the run itself and each of its packets. */
export const rawMaterialQrBatchDedupeKeys = (batchId: string, qrIds: readonly string[]): string[] => [
  rawMaterialQrBatchDedupeKey(batchId),
  ...qrIds.map(rawMaterialQrDedupeKey),
];

/** Queues one production scan. Call inside the transaction appending the production_events row. */
export function enqueueProductionProduced(
  db: SyncWriteHandle,
  payload: ProductionProducedPayload,
  outboxId: string
): boolean {
  return enqueueSyncEvent(db, {
    outboxId,
    aggregateType: SYNC_AGGREGATE.PRODUCTION_PRODUCED,
    aggregateId: payload.eventId,
    dedupeKey: productionProducedDedupeKey(payload.eventId),
    payload: { ...payload },
    nowIso: payload.createdAt,
  });
}
