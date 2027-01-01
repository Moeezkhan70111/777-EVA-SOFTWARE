// CARTON STOCK MOVEMENTS (docs/42, local migration 101, cloud migration 026).
//
// The carton figure moves in exactly one place: moveCartonStock, which changes
// stock_projection_by_variant and the WAREHOUSE row of stock_projection_by_location together. The
// local writers (Manual Production, its void, a gatepass and its cancel) record a carton_stock_events
// row and move the figure through it, in their own transaction. A movement received from another
// computer moves it through the same helper (@erp/sync cartonStockEventContracts.ts), so there is one
// definition of "move the carton figure".
//
// Nothing here clamps. A movement that would take either projection below zero is refused with
// CartonStockWouldGoNegative: a local writer turns it into a reason the operator can act on, and the
// applier parks the event as a named wait. A figure that looks fine and isn't is the one outcome
// this must never produce.
//
// THE ONE EXCEPTION IS A GATEPASS (owner, 12 Nov 2026; @erp/domain cartonMovementMayGoBelowZero): it may take
// more than the store holds, and the figure shows the shortfall as a minus until Manual Production makes it
// up. The figure is never clamped then either: -3 means three cartons left on a gatepass before they were made.
// Local migration 108 lifted the database's own ">= 0" check for this. Every other movement is still refused.

import crypto from "node:crypto";
import {
  CARTON_STOCK_EVENT_TYPE,
  cartonMovementMayGoBelowZero,
  cartonStockDelta,
  isBBillMovement,
  isBStockMovement,
  isCartonAdjustment,
  isCartonStockEventType,
  isCartonTransferMovement,
  isShowroomSaleMovement,
  isTransferStep,
  SITE_STOCK_LOCATION_TYPE,
  STOCK_TRANSFER_DIRECTION,
  TRANSIT_LOCATION_TYPE,
  type CartonStockEventType,
  type StockTransferDirection,
  type TransferStep,
} from "@erp/domain";
import { IN_STORE_LOCATION_TYPE } from "@erp/application";
import { enqueueProductVariant, enqueueSyncEvent, heldLeaseEpoch, leaseDomainOf, SYNC_AGGREGATE, type SyncWriteHandle } from "./syncEvents.js";
import type { BuildHandle } from "./masterRecords.js";
import { cartonCloudIsActive, isLocalCartonMovement, stockRefusalForOutboxRow } from "./stockProtection.js";

type Bindable = string | number | null;

/** What moving the figure needs: the application's database, or the applier's handle. */
export interface CartonSql {
  prepare(sql: string): {
    run(...params: Bindable[]): unknown;
    get(...params: Bindable[]): unknown;
    all(...params: Bindable[]): unknown[];
  };
}

/** A movement would take a projection below zero. Never clamped, never swallowed. */
export class CartonStockWouldGoNegative extends Error {
  constructor(readonly variantId: string) {
    super(`CARTON_STOCK_WOULD_GO_NEGATIVE:${variantId}`);
    this.name = "CartonStockWouldGoNegative";
  }
}

const quantityIn = (sql: CartonSql, query: string, ...params: Bindable[]): number => {
  const row = sql.prepare(query).get(...params) as { quantity_on_hand?: unknown } | undefined;
  return Number(row?.quantity_on_hand ?? 0);
};

export interface CartonMove {
  variantId: string;
  /** The place's type: the store (WAREHOUSE) unless a Stock Transfer names SHOWROOM or TRANSIT (local 144). */
  locationType?: string;
  locationId: string;
  delta: number;
  nowIso: string;
  /**
   * The movement's type, when it has one. It alone decides whether the figure may go below zero
   * (cartonMovementMayGoBelowZero: a gatepass issue only), here and on every computer that applies it.
   */
  eventType?: CartonStockEventType;
  /** The writer's own say: refuse below zero even for a type that may go there (carton QR scanning is on). */
  refuseBelowZero?: boolean;
}

/** THE ONE PLACE the carton figure moves: both projections, together, never below zero but for a gatepass. */
export function moveCartonStock(sql: CartonSql, move: CartonMove): void {
  // B maal has no colour: its figure is the sum of its own movements per article + size (bStock.ts), never a colour's.
  if (move.eventType !== undefined && isBStockMovement(move.eventType)) return;
  const mayGoBelowZero = !move.refuseBelowZero && move.eventType !== undefined && cartonMovementMayGoBelowZero(move.eventType);
  if (move.delta < 0 && !mayGoBelowZero) {
    takeCartons(sql, move);
    return;
  }
  // Adding cartons, or a gatepass taking them: the rows may not exist yet (a product never made), so upsert.
  sql
    .prepare(
      `INSERT INTO stock_projection_by_variant (product_variant_id, quantity_on_hand, last_event_ts, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(product_variant_id) DO UPDATE SET
         quantity_on_hand = quantity_on_hand + excluded.quantity_on_hand,
         last_event_ts = excluded.last_event_ts,
         updated_at = excluded.updated_at`
    )
    .run(move.variantId, move.delta, move.nowIso, move.nowIso);
  sql
    .prepare(
      `INSERT INTO stock_projection_by_location (product_variant_id, location_type, location_id, quantity_on_hand, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(product_variant_id, location_type, location_id) DO UPDATE SET
         quantity_on_hand = quantity_on_hand + excluded.quantity_on_hand,
         updated_at = excluded.updated_at`
    )
    .run(move.variantId, move.locationType ?? IN_STORE_LOCATION_TYPE, move.locationId, move.delta, move.nowIso);
}

/**
 * Taking out: both rows must already hold the cartons. An UPDATE, not the upsert above -- SQLite
 * checks quantity_on_hand >= 0 on the row an upsert WOULD insert, before it finds the conflict.
 */
function takeCartons(sql: CartonSql, move: { variantId: string; locationType?: string; locationId: string; delta: number; nowIso: string }): void {
  const locationType = move.locationType ?? IN_STORE_LOCATION_TYPE;
  const onHand = quantityIn(sql, "SELECT quantity_on_hand FROM stock_projection_by_variant WHERE product_variant_id = ?", move.variantId);
  const inStore = quantityIn(
    sql,
    "SELECT quantity_on_hand FROM stock_projection_by_location WHERE product_variant_id = ? AND location_type = ? AND location_id = ?",
    move.variantId, locationType, move.locationId
  );
  if (onHand + move.delta < 0 || inStore + move.delta < 0) throw new CartonStockWouldGoNegative(move.variantId);
  sql
    .prepare("UPDATE stock_projection_by_variant SET quantity_on_hand = quantity_on_hand + ?, last_event_ts = ?, updated_at = ? WHERE product_variant_id = ?")
    .run(move.delta, move.nowIso, move.nowIso, move.variantId);
  sql
    .prepare(
      `UPDATE stock_projection_by_location SET quantity_on_hand = quantity_on_hand + ?, updated_at = ?
        WHERE product_variant_id = ? AND location_type = ? AND location_id = ?`
    )
    .run(move.delta, move.nowIso, move.variantId, locationType, move.locationId);
}

export interface CartonStockMovement {
  /** Set when the caller's request id is the movement's id. Otherwise one is made. */
  readonly eventId?: string;
  readonly variantId: string;
  readonly eventType: CartonStockEventType;
  readonly cartons: number;
  /** The store (WAREHOUSE) unless a Stock Transfer names SHOWROOM or TRANSIT. */
  readonly locationType?: string;
  readonly locationId: string;
  readonly createdBy: string | null;
  readonly createdAt: string;
  readonly manualProductionEntryId?: string | null;
  readonly gatepassId?: string | null;
  readonly gatepassLineId?: string | null;
  /** Required on an adjustment: why the figure moved. */
  readonly reason?: string | null;
  /** Required on a B bill movement: the bill it belongs to (local 143). */
  readonly saleVoucherId?: string | null;
  /** Refuse below zero even where the type may go there: carton QR scanning is on (see CartonMove). */
  readonly refuseBelowZero?: boolean;
  /** A Stock Transfer's movement names its transfer, line and step (local 145). */
  readonly transfer?: {
    readonly transferId: string;
    readonly lineId: string;
    readonly step: string;
    readonly direction: string;
    readonly revision: number;
  } | null;
  /** A showroom sale movement names its bill and item, and is at the showroom (local 146). */
  readonly showroomSale?: ShowroomSaleRef | null;
}

/**
 * The product goes first. Every movement names one, and another computer waits for it for ever if it
 * never travels. A product used to travel only with its first QR carton, which Manual Production never
 * makes. In the movement's own transaction, so the two commit together. Idempotent by dedupe key, so
 * this costs one queue row per product for all time, and a queue that refuses never costs the movement.
 */
function queueProductOf(sql: CartonSql, variantId: string): void {
  const variant = sql
    .prepare("SELECT id, article, color, size, description, created_at FROM product_variants WHERE id = ? LIMIT 1")
    .get(variantId) as { id: string; article: string; color: string; size: string; description: string | null; created_at: string } | undefined;
  if (!variant) return;
  enqueueProductVariant(
    sql as unknown as SyncWriteHandle,
    { variantId: variant.id, article: variant.article, color: variant.color, size: variant.size, description: variant.description, createdAt: variant.created_at },
    crypto.randomUUID()
  );
}

/**
 * Records a movement made on THIS computer and moves the figure by it. Call only inside the writer's
 * own transaction: the event and the figure change together or not at all.
 */
export function recordCartonStockMovement(sql: CartonSql, movement: CartonStockMovement): string {
  const id = movement.eventId ?? crypto.randomUUID();
  const delta = cartonStockDelta(movement.eventType, movement.cartons);
  const locationType = movement.locationType ?? IN_STORE_LOCATION_TYPE;
  const transfer = movement.transfer ?? null;
  const saleRef = movement.showroomSale ?? null;
  queueProductOf(sql, movement.variantId);
  sql
    .prepare(
      `INSERT INTO carton_stock_events (
         id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id,
         created_by, created_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, sale_voucher_id,
         transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision${saleRef ? ", showroom_bill_id, showroom_bill_item_id" : ""}
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${saleRef ? ", ?, ?" : ""})`
    )
    .run(
      id, movement.variantId, movement.eventType, movement.cartons, delta, locationType, movement.locationId,
      movement.createdBy, movement.createdAt, movement.manualProductionEntryId ?? null, movement.gatepassId ?? null, movement.gatepassLineId ?? null, movement.reason ?? null,
      movement.saleVoucherId ?? null,
      transfer?.transferId ?? null, transfer?.lineId ?? null, transfer?.step ?? null, transfer?.direction ?? null, transfer?.revision ?? null,
      ...(saleRef ? [saleRef.billId, saleRef.itemId] : [])
    );
  moveCartonStock(sql, {
    variantId: movement.variantId,
    locationType,
    locationId: movement.locationId,
    delta,
    nowIso: movement.createdAt,
    eventType: movement.eventType,
    refuseBelowZero: movement.refuseBelowZero,
  });
  return id;
}

/**
 * Where a gatepass takes `cartons` of a variant from: the store rows holding it, fullest first.
 * With one store that is one row. What the store does not hold is taken from `shortfallFrom` (this
 * computer's store), taking it below zero. Without one, a shortfall is refused as before.
 */
export function storeRowsToTakeFrom(
  sql: CartonSql,
  variantId: string,
  cartons: number,
  shortfallFrom?: string
): Array<{ locationId: string; cartons: number }> {
  const rows = sql
    .prepare(
      `SELECT location_id, quantity_on_hand FROM stock_projection_by_location
        WHERE product_variant_id = ? AND location_type = ? AND quantity_on_hand > 0
        ORDER BY quantity_on_hand DESC, location_id`
    )
    .all(variantId, IN_STORE_LOCATION_TYPE) as Array<{ location_id: string; quantity_on_hand: number }>;
  const taken: Array<{ locationId: string; cartons: number }> = [];
  let left = cartons;
  for (const row of rows) {
    if (left === 0) break;
    const take = Math.min(left, Number(row.quantity_on_hand));
    taken.push({ locationId: String(row.location_id), cartons: take });
    left -= take;
  }
  if (left > 0) {
    const store = shortfallFrom?.trim();
    if (!store) throw new CartonStockWouldGoNegative(variantId);
    const same = taken.find((row) => row.locationId === store);
    if (same) same.cartons += left;
    else taken.push({ locationId: store, cartons: left });
  }
  return taken;
}

// ─── On the wire ────────────────────────────────────────────────────────────

export interface CartonStockEventPayload {
  readonly eventId: string;
  readonly productVariantId: string;
  readonly eventType: CartonStockEventType;
  readonly quantity: number;
  readonly balanceDelta: number;
  /** WAREHOUSE for every movement but a Stock Transfer's, which may also be SHOWROOM or TRANSIT (docs/65). */
  readonly locationType: string;
  readonly locationId: string;
  readonly createdBy: string | null;
  readonly createdAt: string;
  readonly manualProductionEntryId: string | null;
  readonly gatepassId: string | null;
  readonly gatepassLineId: string | null;
  readonly reason: string | null;
  /** A Stock Transfer's movement names its transfer, line, step, direction and revision; every other movement null. */
  readonly transfer: CartonTransferRef | null;
  /** A showroom sale movement names its bill and item; every other movement null (local 146). */
  readonly showroomSale: ShowroomSaleRef | null;
  /** The B bill a B_BILL_ISSUE or B_BILL_RETURN belongs to; null on every other movement. */
  readonly saleVoucherId: string | null;
}

export interface ShowroomSaleRef {
  readonly billId: string;
  readonly itemId: string;
}

/** A showroom sale movement's references, or null when either is missing. */
function readShowroomSaleRef(payload: Record<string, unknown>): ShowroomSaleRef | null {
  const billId = requiredText(payload.showroomBillId);
  const itemId = requiredText(payload.showroomBillItemId);
  return billId === null || itemId === null ? null : { billId, itemId };
}

const isAbsent = (value: unknown): boolean => value === null || value === undefined;

export interface CartonTransferRef {
  readonly transferId: string;
  readonly lineId: string;
  readonly step: TransferStep;
  readonly direction: StockTransferDirection;
  readonly revision: number;
}

const TRANSFER_PLACES: ReadonlySet<unknown> = new Set([...Object.values(SITE_STOCK_LOCATION_TYPE), TRANSIT_LOCATION_TYPE]);
const DIRECTIONS: ReadonlySet<unknown> = new Set(Object.values(STOCK_TRANSFER_DIRECTION));

/** A transfer movement's references, or null when any is missing or not what it must be. */
function readTransferRef(payload: Record<string, unknown>): CartonTransferRef | null {
  const transferId = requiredText(payload.transferId);
  const lineId = requiredText(payload.transferLineId);
  const { transferStep: step, transferDirection: direction, transferRevision: revision } = payload;
  if (transferId === null || lineId === null || !isTransferStep(step) || !DIRECTIONS.has(direction)) return null;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return null;
  return { transferId, lineId, step, direction: direction as StockTransferDirection, revision };
}

/**
 * Where a movement may be, and what it names: a transfer's in its places with its references, a showroom sale's at the
 * showroom with its bill, any other in the store naming neither.
 */
function movementPlaceOk(eventType: CartonStockEventType, payload: Record<string, unknown>, transfer: CartonTransferRef | null, saleRef: ShowroomSaleRef | null): boolean {
  const transferNamed = [payload.transferId, payload.transferLineId, payload.transferStep, payload.transferDirection, payload.transferRevision];
  const saleNamed = [payload.showroomBillId, payload.showroomBillItemId];
  // A B bill's movement names its bill (sale_voucher_id); a transfer or showroom sale never does.
  const othersNamed = [payload.manualProductionEntryId, payload.gatepassId, payload.gatepassLineId, payload.saleVoucherId];
  if (isCartonTransferMovement(eventType)) {
    return transfer !== null && TRANSFER_PLACES.has(payload.locationType) && [...othersNamed, ...saleNamed].every(isAbsent);
  }
  if (isShowroomSaleMovement(eventType)) {
    return saleRef !== null && payload.locationType === SITE_STOCK_LOCATION_TYPE.SHOWROOM && [...othersNamed, ...transferNamed].every(isAbsent);
  }
  return payload.locationType === IN_STORE_LOCATION_TYPE && [...transferNamed, ...saleNamed].every(isAbsent);
}

export const cartonStockEventDedupeKey = (eventId: string): string => `${SYNC_AGGREGATE.CARTON_STOCK_EVENT}:${eventId}`;

const requiredText = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** Absent is null. Present must be real text: a number or an empty string is a broken payload. */
const optionalText = (value: unknown): { ok: boolean; value: string | null } => {
  if (value === null || value === undefined) return { ok: true, value: null };
  return typeof value === "string" && value.trim() !== "" ? { ok: true, value } : { ok: false, value: null };
};

/**
 * The movement as sent, or null when any part of it is missing or inconsistent (R25). The delta must
 * be exactly what the type says for the quantity: anything else is a broken event, never applied.
 */
export function readCartonStockEventPayload(payload: Record<string, unknown>): CartonStockEventPayload | null {
  const eventId = requiredText(payload.eventId);
  const productVariantId = requiredText(payload.productVariantId);
  const locationId = requiredText(payload.locationId);
  const createdAt = requiredText(payload.createdAt);
  const { eventType, quantity, balanceDelta } = payload;
  const references = [payload.createdBy, payload.manualProductionEntryId, payload.gatepassId, payload.gatepassLineId, payload.reason, payload.saleVoucherId].map(optionalText);
  if (eventId === null || productVariantId === null || locationId === null || createdAt === null) return null;
  if (!isCartonStockEventType(eventType)) return null;
  const transfer = isCartonTransferMovement(eventType) ? readTransferRef(payload) : null;
  const showroomSale = isShowroomSaleMovement(eventType) ? readShowroomSaleRef(payload) : null;
  if (!movementPlaceOk(eventType, payload, transfer, showroomSale)) return null;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity <= 0) return null;
  if (balanceDelta !== cartonStockDelta(eventType, quantity)) return null;
  if (references.some((reference) => !reference.ok)) return null;
  const [createdBy, manualProductionEntryId, gatepassId, gatepassLineId, reason, saleVoucherId] = references.map((reference) => reference.value);
  if (isCartonAdjustment(eventType) && (!reason || !createdBy)) return null;
  if (isBBillMovement(eventType) && !saleVoucherId) return null;
  return {
    eventId, productVariantId, eventType, quantity, balanceDelta, locationType: String(payload.locationType), locationId, createdAt,
    createdBy: createdBy ?? null,
    manualProductionEntryId: manualProductionEntryId ?? null,
    gatepassId: gatepassId ?? null,
    gatepassLineId: gatepassLineId ?? null,
    reason: reason ?? null,
    transfer,
    showroomSale,
    saleVoucherId: saleVoucherId ?? null,
  };
}

/** A stored row as the wire payload, read back through the receiver's own reader. */
export function cartonStockEventPayloadOf(row: Record<string, unknown>): CartonStockEventPayload | null {
  return readCartonStockEventPayload({
    eventId: row.id,
    productVariantId: row.product_variant_id,
    eventType: row.event_type,
    quantity: Number(row.quantity),
    balanceDelta: Number(row.balance_delta),
    locationType: row.location_type,
    locationId: row.location_id,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    manualProductionEntryId: row.manual_production_entry_id ?? null,
    gatepassId: row.gatepass_id ?? null,
    gatepassLineId: row.gatepass_line_id ?? null,
    reason: row.reason ?? null,
    transferId: row.transfer_id ?? null,
    transferLineId: row.transfer_line_id ?? null,
    transferStep: row.transfer_step ?? null,
    transferDirection: row.transfer_direction ?? null,
    transferRevision: row.transfer_revision == null ? null : Number(row.transfer_revision),
    showroomBillId: row.showroom_bill_id ?? null,
    showroomBillItemId: row.showroom_bill_item_id ?? null,
    saleVoucherId: row.sale_voucher_id ?? null,
  });
}

/** The payload as it goes on the wire: the transfer's references flat, as the reader reads them. */
export function cartonStockEventWire(event: CartonStockEventPayload): Record<string, unknown> {
  const { transfer, showroomSale, ...rest } = event;
  return {
    ...rest,
    transferId: transfer?.transferId ?? null,
    transferLineId: transfer?.lineId ?? null,
    transferStep: transfer?.step ?? null,
    transferDirection: transfer?.direction ?? null,
    transferRevision: transfer?.revision ?? null,
    showroomBillId: showroomSale?.billId ?? null,
    showroomBillItemId: showroomSale?.itemId ?? null,
  };
}

// ─── Queueing for sending ───────────────────────────────────────────────────

export interface CartonStockBuildResult {
  readonly queued: number;
  readonly unqueued: number;
  /** Movements of stock made before Carton Cloud was activated here: retired, never queued (stockProtection.ts). */
  readonly heldBack?: number;
  /** True when nothing was built because Carton Cloud is not active on this computer: every mark waits, untouched. */
  readonly notActivated?: boolean;
}

/**
 * Queues every captured movement that carries a carton lease epoch, in one transaction, in the order
 * they were recorded. Not by the mark's time: two movements in one millisecond would then go by their
 * random ids, and a take-out could leave ahead of the stock it takes from.
 * A mark without an epoch (made before this computer held the lease) is left: it was never this
 * computer's to send. An event is never deleted, so a mark always finds its row.
 */
export function buildCartonStockEvents(db: BuildHandle, nowIso: string, limit = 500): CartonStockBuildResult {
  // Off until activated: no carton movement is built at all, and none of these marks is touched.
  if (!cartonCloudIsActive(db)) return { queued: 0, unqueued: 0, heldBack: 0, notActivated: true };
  // The factory's movements, then the showroom's (docs/65): each under its own lease, the same in every other way.
  const factory = buildMovementsOfType(db, SYNC_AGGREGATE.CARTON_STOCK_EVENT, nowIso, limit);
  const showroom = buildMovementsOfType(db, SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT, nowIso, limit);
  return {
    queued: factory.queued + showroom.queued,
    unqueued: factory.unqueued + showroom.unqueued,
    heldBack: (factory.heldBack ?? 0) + (showroom.heldBack ?? 0),
  };
}

type MovementType = typeof SYNC_AGGREGATE.CARTON_STOCK_EVENT | typeof SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT;

function buildMovementsOfType(db: BuildHandle, type: MovementType, nowIso: string, limit: number): CartonStockBuildResult {
  const marks = db
    .prepare(
      `SELECT d.record_id, d.lease_epoch FROM sync_dirty_records d
         LEFT JOIN carton_stock_events e ON e.id = d.record_id
        WHERE d.aggregate_type = ? AND d.lease_epoch IS NOT NULL ORDER BY e.rowid, d.record_id LIMIT ?`
    )
    .all(type, limit) as Array<{ record_id: string; lease_epoch: number }>;
  if (marks.length === 0) return { queued: 0, unqueued: 0, heldBack: 0 };

  let queued = 0;
  let unqueued = 0;
  let heldBack = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const mark of marks) {
      // A movement of test stock -- made before activation, or of a test gatepass or Manual Production entry (a cancel
      // or void made since): excluded for ever, so its mark is retired. Counted; the pass logs it (stockProtection.ts).
      if (isLocalCartonMovement(db, mark.record_id)) {
        db.prepare("DELETE FROM sync_dirty_records WHERE aggregate_type = ? AND record_id = ?").run(type, mark.record_id);
        heldBack += 1;
        continue;
      }
      if (queueOne(db, type, mark, nowIso)) {
        db.prepare("DELETE FROM sync_dirty_records WHERE aggregate_type = ? AND record_id = ?").run(type, mark.record_id);
        queued += 1;
      } else {
        unqueued += 1;
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { queued, unqueued, heldBack };
}

/** True when the movement is in the outbox: queued now, or by an earlier pass. */
function queueOne(db: BuildHandle, type: MovementType, mark: { record_id: string; lease_epoch: number }, nowIso: string): boolean {
  const row = db.prepare("SELECT * FROM carton_stock_events WHERE id = ?").all(mark.record_id)[0] as Record<string, unknown> | undefined;
  const payload = row === undefined ? null : cartonStockEventPayloadOf(row);
  if (payload === null) return false;
  // One dedupe key for a movement, whichever lease it goes under: it can never be queued twice.
  const dedupeKey = cartonStockEventDedupeKey(payload.eventId);
  const ok = enqueueSyncEvent(db, {
    outboxId: crypto.randomUUID(),
    aggregateType: type,
    aggregateId: payload.eventId,
    dedupeKey,
    payload: cartonStockEventWire(payload),
    nowIso,
    leaseEpoch: Number(mark.lease_epoch),
  });
  return ok || db.prepare("SELECT 1 AS here FROM sync_outbox WHERE dedupe_key = ?").all(dedupeKey).length > 0;
}

/**
 * Movements the cloud refused because this computer had lost the carton lease when they were sent. They
 * happened, and this computer's figure holds them, so they must not stay stuck or be dropped. Once it
 * holds the lease again they go out under the epoch it holds now, as the same events: the dedupe key
 * and the id are unchanged, so nothing can count twice. Until then they stay visible (reconciliation).
 *
 * Only NOT_LEASE_HOLDER: any other refusal is about the event, and sending it again cannot help.
 *
 * The documents of the production-to-cash workflow get the same treatment, each under its own lease (docs/43): a
 * bill or a payment made offline must not be lost for losing the lease. A record goes out as the same revision.
 */
export function resendCartonMovementsRefusedForLease(db: BuildHandle, nowIso: string): number {
  // Every one of these is stock: none goes again unless Carton Cloud is active, and then only what was made after
  // activation (stockProtection.ts). A refusal for local stock is left exactly where it is.
  if (!cartonCloudIsActive(db)) return 0;
  let resent = 0;
  for (const type of RESENT_WHEN_LEASE_RETURNS) {
    const domain = leaseDomainOf(type);
    const epoch = domain === null ? null : heldLeaseEpoch(db, domain);
    if (epoch === null) continue;
    const refused = db
      .prepare(
        `SELECT id FROM sync_outbox
          WHERE aggregate_type = ? AND status IN ('FAILED', 'DEAD_LETTER') AND last_error LIKE '%NOT_LEASE_HOLDER%' AND lease_epoch <> ?`
      )
      .all(type, epoch) as Array<{ id: string }>;
    const resend = db.prepare(
      `UPDATE sync_outbox
          SET status = 'PENDING', lease_epoch = ?, lock_token = NULL, attempts = 0, transient_attempts = 0, available_at = ?, updated_at = ?
        WHERE id = ?`
    );
    for (const { id } of refused) {
      if (stockRefusalForOutboxRow(db, String(id)) !== null) continue;
      resent += Number(resend.run(epoch, nowIso, nowIso, String(id)).changes);
    }
  }
  return resent;
}

const RESENT_WHEN_LEASE_RETURNS = [
  SYNC_AGGREGATE.CARTON_STOCK_EVENT,
  SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT,
  SYNC_AGGREGATE.STOCK_TRANSFER,
  SYNC_AGGREGATE.STOCK_RETURN,
  SYNC_AGGREGATE.MANUAL_PRODUCTION_ENTRY,
  SYNC_AGGREGATE.CARTON_STOCK_ADJUSTMENT,
  SYNC_AGGREGATE.PRODUCTION_DAY,
  SYNC_AGGREGATE.GATEPASS,
  SYNC_AGGREGATE.SALE_VOUCHER,
  SYNC_AGGREGATE.CASH_VOUCHER,
] as const;

export { CARTON_STOCK_EVENT_TYPE };
