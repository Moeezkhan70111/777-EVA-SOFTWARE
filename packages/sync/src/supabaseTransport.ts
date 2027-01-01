// Talking to the real project, over PostgREST, as a signed-in device.
//
// PUSH. Through migration 006's RPCs, never by inserting a row: that migration revokes the
// direct insert, so push_qr_master and push_production_produced are the only way in, and each
// validates this computer's claim in the same transaction as the write. The log is still filled
// by the trigger in migration 003, which is what stops a device forging an entry. A retried
// push is a no-op because the RPCs insert ON CONFLICT DO NOTHING, and each row is answered
// separately so one refusal costs the rest of the batch nothing.
//
// THE CLAIM COMES FIRST. claimDevice() must succeed before send() will try anything: a copied
// enrolment is detected by the server evicting the previous holder, and a write presenting a
// superseded epoch is refused. A refused claim is a verdict on the DEVICE, never on a queued
// event, so it is transient and parks nothing.
//
// PULL. Changes are read from sync_event_log, ordered by seq, from the cursor. The reader may
// walk `seq > cursor` because migration 003's advisory lock makes position order the same as
// commit order — see pull.ts for the argument.
//
// STILL ONLY QR_MASTER IN PRACTICE. Both contracts can now be carried, but
// SUPABASE_PUSHABLE_AGGREGATES still lists carton identities alone, so the drain claims nothing
// else and production scans wait as PENDING rather than being refused into the dead-letter
// queue. Enabling them is a one-line decision, not unwritten work. Anything else that reaches
// `send` is refused as undeliverable, because it has no contract at all.
//
// WHAT IS NEVER LOGGED OR RETURNED. The publishable key and the access token go out in headers
// and come back in nothing. Failures carry the service's own message, scrubbed by redactSecrets.

import {
  SYNC_AGGREGATE,
  readProductVariantPayload,
  readProductionProducedPayload,
  readQrMasterPayload,
  readRawMaterialQrBatchPayload,
  readRawMaterialQrPayload,
  readStockEventPayload,
  readCartonStockEventPayload,
  MASTER_RECORD_TYPES,
  isMasterRecordType,
  readLeasedRecordPayload,
} from "@erp/data";
import { readDomainLeases, type DomainLease } from "./leases.js";
import { readScreenPolicy, type ScreenPolicies, type ScreenPolicy } from "./screenPolicies.js";
import { readDeviceSite, type DeviceSite } from "./deviceSites.js";
import type { AccountCall, AccountFunctionName } from "./accountsClient.js";
import { CLOUD_ORIGIN, type SyncEnvelope } from "./contract.js";
import { measureClockSkew } from "./clockSkew.js";
import { HttpError, readServiceError, redactSecrets, requestJson, type JsonResponse } from "./httpJson.js";
import type { FailureKind } from "./outboxQueue.js";
import { asRow } from "./sqlPort.js";
import type { SupabaseDeviceAuth } from "./supabaseAuth.js";
import { PictureStore } from "./pictureStore.js";
import type { SyncAck, SyncChange, SyncPullTransport, SyncTransport } from "./transport.js";
import { SyncTransportError } from "./transport.js";

export interface SupabaseTransportOptions {
  readonly url: string;
  readonly anonKey: string;
  readonly auth: SupabaseDeviceAuth;
  readonly timeoutMs?: number;
  /** This computer's clock. A test passes its own, to be a computer whose clock is wrong. */
  readonly now?: () => number;
}

/** What a successful claim hands back, and what every later write must present. */
interface ClaimHeld {
  readonly epoch: number;
  readonly holder: string;
}

export interface ClaimRequest {
  /** This installation's deviceId, from device-identity.json by way of the scan context. */
  readonly deviceId: string;
  readonly workstationId: string;
  readonly appVersion?: string;
  /**
   * This computer's document-number block (numberRange.ts), or null when none is recorded. The
   * cloud registers it on the first claim and refuses a second computer on it (migration 018).
   */
  readonly numberBlock: number | null;
}

export type ClaimOutcome = { readonly ok: true; readonly epoch: number; readonly holder: string } | {
  readonly ok: false;
  /**
   * The server's own word: NOT_ENROLLED, REVOKED, BINDING_INCOMPLETE, DEVICE_MISMATCH,
   * WORKSTATION_MISMATCH, or one of 018's NUMBER_BLOCK_MISSING, NUMBER_BLOCK_TAKEN,
   * NUMBER_BLOCK_CHANGED.
   */
  readonly reason: string;
  /** For a number-block refusal: the block taken, or the one this computer holds in the cloud. */
  readonly block?: number;
};

/**
 * Refusals that are about the DEVICE rather than about an event. Migration 006 raises each of
 * these with errcode 42501, so they would otherwise be read as "the service refused this
 * carton" and park perfectly good work the moment a device was revoked.
 */
const CLAIM_REFUSALS = new Set([
  "NOT_ENROLLED",
  "REVOKED",
  "BINDING_INCOMPLETE",
  "NOT_CLAIMED",
  "CLAIM_SUPERSEDED",
  // 018: this computer holds no number block, so every write is refused until a claim registers one.
  "NUMBER_BLOCK_NOT_REGISTERED",
]);

/**
 * The aggregate types this transport can actually send. The drain is told to claim only these.
 *
 * ORDER MATTERS HERE ONLY AS DOCUMENTATION -- leaseBatch sorts identities first and send() offers
 * cartons before scans. What this list controls is which rows are ever claimed at all.
 *
 * PRODUCTION_PRODUCED joined QR_MASTER once its three prerequisites were met, and not before:
 *
 *   1. leaseBatch claims carton identities ahead of scans, so a scan cannot be offered in a batch
 *      whose carton fell into the next one (outboxQueue.ts).
 *   2. QR_NOT_REGISTERED_YET is TRANSIENT, so an ordering miss makes a scan wait instead of
 *      spending its bounded refusal budget (matchResults below).
 *   3. The drain settles a thrown send by the transport's own classification rather than always
 *      TRANSIENT, so a refused CALL parks instead of retrying for ever (drain.ts).
 *
 * The other four types the outbox can hold -- PRODUCTION_EVENT, DISPATCH_EVENT, RETURN_EVENT,
 * PROJECTION -- stay off this list because they have no contract on either side. They are never
 * claimed, so they wait as PENDING rather than being refused and parked.
 */
export const SUPABASE_PUSHABLE_AGGREGATES: readonly string[] = [
  SYNC_AGGREGATE.PRODUCT_VARIANT,
  // QR_MASTER and PRODUCTION_PRODUCED are OFF this list (Phase 1, local stock protection). Every
  // carton label and production scan in a local database is test data, and carton QR is on hold,
  // so neither is ever claimed. They wait as PENDING and are counted, never sent and never parked
  // (stockProtection.ts in @erp/data). The contracts above stay, ready for when QR is approved.
  // Leased (cloud migration 012): sent only with the lease epoch they were written under, and a
  // row queued without one is never claimed (outboxQueue.ts). A run travels before its packets.
  SYNC_AGGREGATE.RAW_MATERIAL_QR_BATCH,
  SYNC_AGGREGATE.RAW_MATERIAL_QR,
  // Master data, whole by revision (cloud migration 013), prerequisites first.
  ...MASTER_RECORD_TYPES,
  // Raw-material stock movements (cloud migration 015), after the materials they move.
  SYNC_AGGREGATE.STOCK_EVENT,
  // Carton stock movements (cloud migration 026), after the products they move, and the showroom's (cloud 072).
  SYNC_AGGREGATE.CARTON_STOCK_EVENT,
  SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT,
];

/** What one computer reports about itself (cloud migration 014). Counts and words only. */
export interface SyncHealthReport {
  readonly waiting: number;
  readonly stuck: number;
  readonly stale: number;
  readonly oldestWaitingSince: string | null;
  /** Up to five waits, in words, each with the record that would end it when there is one ("TYPE:id"). */
  readonly sample: ReadonlyArray<{ readonly subject: string; readonly waitingFor: string; readonly since: string; readonly needs?: string }>;
  readonly deadLetters: number;
  readonly unsentMarks: number;
  /** Who is signed in on this computer (cloud 061). A cloud before 061 ignores it. */
  readonly signedIn?: ReadonlyArray<SignedInAccount>;
  /** Changes this computer still has to send (cloud 068), so a lease is never moved off it before they go. */
  readonly outboxPending?: number;
}

/** One account signed in on a computer: its name, and whether it is the one on screen. */
export interface SignedInAccount {
  readonly username: string;
  readonly active: boolean;
  /** The screens this account can open on that computer, as route ids; absent until it has been on screen. */
  readonly screens?: readonly string[];
}

/** A route id as the app names its screens ("manual-production"). Anything else is dropped. */
const SCREEN_ID = /^[a-z0-9-]{1,60}$/;

/** The most screens one account carries; the cloud keeps no more (061). */
export const MOST_SCREENS = 80;

/** One computer's last report, as another computer of the factory reads it. */
export interface DeviceSyncHealth extends Omit<SyncHealthReport, "signedIn" | "outboxPending"> {
  readonly deviceId: string;
  readonly label: string;
  readonly reportedAt: string;
  /** Null when the cloud keeps no list (before cloud 061). */
  readonly signedIn: SignedInAccount[] | null;
  /** Changes it still had to send at that report; null when not known (cloud before 068, or an older version there). */
  readonly outboxPending: number | null;
}

/** Why the cloud refused to move a lease (cloud 068); NOT_SUPPORTED on a project without it. */
export type LeaseMoveRefusal =
  | "NOT_CONTROLLER"
  | "NOT_AN_ACTIVE_DEVICE"
  | "UNKNOWN_DOMAIN"
  | "HOLDER_HAS_UNSENT"
  | "HOLDER_NOT_REPORTED"
  | "NOT_SUPPORTED"
  | "REFUSED";

export type LeaseMoveAnswer =
  | { readonly accepted: true; readonly unchanged: boolean }
  | { readonly accepted: false; readonly reason: LeaseMoveRefusal; readonly pending?: number };

const LEASE_MOVE_REFUSALS: ReadonlySet<string> = new Set([
  "NOT_CONTROLLER", "NOT_AN_ACTIVE_DEVICE", "UNKNOWN_DOMAIN", "HOLDER_HAS_UNSENT", "HOLDER_NOT_REPORTED",
]);

/** What fetchLeases learned. Not knowing is an answer too: the cache then keeps what it had. */
export type LeaseFetch =
  | { readonly ok: true; readonly leases: DomainLease[] }
  | {
      readonly ok: false;
      /** NOT_SUPPORTED: the project has no current_leases (no cloud migration 011). UNREADABLE: malformed. */
      readonly reason: "NOT_SUPPORTED" | "UNREADABLE";
    };

/**
 * PostgreSQL error codes that mean "sending this again will fail in exactly the same way".
 *
 *   23503 foreign key violation -- the product variant is not in the cloud yet
 *   23514 check violation       -- a value the schema refuses
 *   42501 insufficient privilege -- Row Level Security said no, e.g. the device is not enrolled
 */
const PERMANENT_CODES = new Set(["23503", "23514", "42501"]);

export class SupabaseSyncTransport implements SyncTransport, SyncPullTransport {
  /** The claim this process holds. In memory only, and gone when the process is. */
  private held: ClaimHeld | null = null;
  /** This computer's clock against the cloud's at the last good reply. Null before there is one. */
  private latestClockSkewMs: number | null = null;

  constructor(private readonly options: SupabaseTransportOptions) {}

  clockSkewMs(): number | null {
    return this.latestClockSkewMs;
  }

  /**
   * A current access token for this computer's session -- for the realtime doorbell, which joins its
   * channel as this computer, through the same policies the pull reads under.
   */
  accessToken(): Promise<string> {
    return this.options.auth.accessToken();
  }

  /** The cloud's picture store (cloud 045), signed in as this same computer (the Pictures page, 29 Nov 2026). */
  pictureStore(): PictureStore {
    return new PictureStore({ url: this.options.url, anonKey: this.options.anonKey, auth: this.options.auth, timeoutMs: this.options.timeoutMs });
  }

  // ─── The claim ────────────────────────────────────────────────────────────

  /**
   * Claims this computer's device identity, and holds the epoch every later write must present.
   *
   * Migration 006 bumps the epoch under a row lock and hands back a fresh holder, so two
   * computers presenting one enrolment evict each other: the loser's next write is refused with
   * CLAIM_SUPERSEDED. Nothing may be sent before this succeeds, and `send` refuses to try.
   *
   * A refusal is an answer about the DEVICE, never about a queued event. The caller stops the
   * pass; it must not let the queue spend attempts on it.
   */
  async claimDevice(request: ClaimRequest): Promise<ClaimOutcome> {
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/claim_device`,
        method: "POST",
        headers,
        body: JSON.stringify({
          p_device_id: request.deviceId,
          p_workstation_id: request.workstationId,
          p_app_version: request.appVersion ?? null,
          p_number_block: request.numberBlock,
        }),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }

    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }

    const answer = parseJsonObject(response.text, "the claim answer was not readable");
    if (answer.ok !== true) {
      const reason = typeof answer.reason === "string" ? answer.reason : "CLAIM_REFUSED";
      this.held = null;
      const block = Number(answer.block);
      return Number.isSafeInteger(block) && block >= 1 ? { ok: false, reason, block } : { ok: false, reason };
    }

    const epoch = Number(answer.epoch);
    const holder = typeof answer.holder === "string" ? answer.holder : "";
    if (!Number.isFinite(epoch) || holder === "") {
      throw new SyncTransportError("the claim answer carried no epoch");
    }
    this.held = { epoch, holder };
    return { ok: true, epoch, holder };
  }

  /** True once this computer holds a claim in this process. */
  get claimed(): boolean {
    return this.held !== null;
  }

  /**
   * Confirms the claim this process already holds, WITHOUT taking a new one.
   *
   * WHY THIS EXISTS. Every pass used to call claimDevice, which bumps the epoch under a row lock
   * and supersedes the previous holder — its own. Five passes produced epoch 5 and nine rows in
   * device_claim_events, and two consequences followed:
   *
   *   The epoch stopped meaning anything. It is supposed to signal that SOMEBODY ELSE claimed
   *   this enrolment, which is the eviction signal the whole design rests on. Churning it every
   *   pass buries a real takeover in noise.
   *
   *   The audit grew about two rows per pass, forever, in an append-only table a client cannot
   *   prune — roughly 576 rows a day per computer at a five-minute interval.
   *
   * heartbeat_device (migration 006) validates the held epoch and holder through
   * claim_is_current and updates last_seen_at, bumping nothing. So a claim is taken ONCE per
   * process, and afterwards only confirmed. The epoch then increments exactly when it should:
   * on a restart, or on a genuine eviction.
   *
   * A refusal here clears the held claim so the caller re-claims. CLAIM_SUPERSEDED is the
   * interesting one — it is another installation having taken this enrolment, which is precisely
   * the case re-claiming is for.
   */
  async heartbeatDevice(): Promise<ClaimOutcome> {
    const held = this.held;
    if (held === null) return { ok: false, reason: "NOT_CLAIMED" };

    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/heartbeat_device`,
        method: "POST",
        headers,
        body: JSON.stringify({ p_epoch: held.epoch, p_holder: held.holder }),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      // Unreachable is not a verdict on the claim: keep holding it and let the pass fail as a
      // transport error, exactly as any other call would.
      throw asTransportError(error);
    }

    if (response.status < 200 || response.status >= 300) {
      // claim_is_current raises with 42501 for every refusal it can give (NOT_ENROLLED, REVOKED,
      // BINDING_INCOMPLETE, NOT_CLAIMED, CLAIM_SUPERSEDED). Any of them means this claim is no
      // longer usable, so it is dropped and the caller takes a fresh one.
      const error = readServiceError(response.status, response.text);
      this.held = null;
      return { ok: false, reason: error.message };
    }

    const answer = parseJsonObject(response.text, "the heartbeat answer was not readable");
    if (answer.ok !== true) {
      this.held = null;
      return { ok: false, reason: typeof answer.reason === "string" ? answer.reason : "HEARTBEAT_REFUSED" };
    }
    return { ok: true, epoch: held.epoch, holder: held.holder };
  }

  // ─── Push ─────────────────────────────────────────────────────────────────

  /**
   * Offers a batch, and answers each event separately.
   *
   * ONE CALL, ONE ANSWER PER ROW. Migration 006's RPCs report INSERTED, DUPLICATE or REFUSED
   * for every row they were given, so the old fast-path/slow-path dance — one batch insert,
   * then a row at a time to find which one PostgREST had refused — is gone. A refusal no longer
   * costs the rest of the batch anything.
   *
   * AN EVENT WITHOUT AN ANSWER IS NOT ACKNOWLEDGED. Nothing is invented for a row the service
   * did not mention: the drain treats a missing ack as undeliverable and offers it again, which
   * is the only safe reading of silence.
   */
  async send(envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    if (envelopes.length === 0) return [];

    // Structural, not a courtesy: without a claim the server refuses every write anyway, and
    // trying would spend the queue's patience on a question only the claim can answer.
    const held = this.held;
    if (held === null) {
      throw new SyncTransportError("this computer has not claimed its device identity");
    }

    const acks: SyncAck[] = [];
    const variants: SyncEnvelope[] = [];
    const cartons: SyncEnvelope[] = [];
    const scans: SyncEnvelope[] = [];
    const runs: SyncEnvelope[] = [];
    const packets: SyncEnvelope[] = [];
    const records: SyncEnvelope[] = [];
    const movements: SyncEnvelope[] = [];
    const cartonMovements: SyncEnvelope[] = [];

    for (const envelope of envelopes) {
      if (envelope.aggregateType === SYNC_AGGREGATE.PRODUCT_VARIANT) {
        variants.push(envelope);
      } else if (envelope.aggregateType === SYNC_AGGREGATE.QR_MASTER) {
        cartons.push(envelope);
      } else if (envelope.aggregateType === SYNC_AGGREGATE.PRODUCTION_PRODUCED) {
        scans.push(envelope);
      } else if (envelope.aggregateType === SYNC_AGGREGATE.RAW_MATERIAL_QR_BATCH) {
        runs.push(envelope);
      } else if (envelope.aggregateType === SYNC_AGGREGATE.RAW_MATERIAL_QR) {
        packets.push(envelope);
      } else if (isMasterRecordType(envelope.aggregateType)) {
        records.push(envelope);
      } else if (envelope.aggregateType === SYNC_AGGREGATE.STOCK_EVENT) {
        movements.push(envelope);
      } else if (envelope.aggregateType === SYNC_AGGREGATE.CARTON_STOCK_EVENT || envelope.aggregateType === SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT) {
        // The showroom's carton movements go the same way, under its own lease (cloud 072, docs/65).
        cartonMovements.push(envelope);
      } else {
        acks.push({
          dedupeKey: envelope.dedupeKey,
          accepted: false,
          reason: `NOT_SENDABLE_YET:${envelope.aggregateType}`,
          // The event is fine; this transport cannot carry it yet. Treated as undeliverable so
          // it waits rather than being parked. The drain is told not to claim it at all, so
          // this is a guard rather than a path anything normally takes.
          failure: "TRANSIENT",
        });
      }
    }

    // PREREQUISITE ORDER WITHIN ONE CALL: a variant before a carton of it, a carton before a
    // scan of it. The lease already sorts the batch this way (outboxQueue.ts), and this keeps
    // the guarantee even if a caller hands the envelopes over in any order.
    if (variants.length > 0) acks.push(...(await this.pushVariants(held, variants)));
    if (cartons.length > 0) acks.push(...(await this.pushCartons(held, cartons)));
    if (scans.length > 0) acks.push(...(await this.pushScans(held, scans)));
    // The same rule for raw material: the materials and parties a run names, then the run, then its
    // packets -- so a computer reading the log receives each before what needs it.
    if (records.length > 0) acks.push(...(await this.pushLeasedRecords(held, records)));
    if (runs.length > 0) acks.push(...(await this.pushRuns(held, runs)));
    if (packets.length > 0) acks.push(...(await this.pushPackets(held, packets)));
    // A material's revision before a movement of it.
    if (movements.length > 0) acks.push(...(await this.pushStockEvents(held, movements)));
    // A product before a carton movement of it (the variants went first, above).
    if (cartonMovements.length > 0) acks.push(...(await this.pushCartonStockEvents(held, cartonMovements)));
    return acks;
  }

  /**
   * Product variants, through push_product_variant.
   *
   * Sent so a carton of a newly created product is not refused UNKNOWN_PRODUCT_VARIANT. Only the
   * identity travels: migration 008 writes `status` itself and accepts no price at all, so a
   * client cannot send the company's pricing even by mistake.
   */
  private async pushVariants(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();

    for (const envelope of envelopes) {
      const variant = readProductVariantPayload(envelope.payload);
      if (variant === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      byAggregate.set(variant.variantId, envelope);
      rows.push({
        id: variant.variantId,
        article: variant.article,
        color: variant.color,
        size: variant.size,
        description: variant.description,
        created_at: variant.createdAt,
      });
    }

    const acks = envelopesWithUnreadablePayloads(byAggregate);
    if (rows.length === 0) return acks;

    const results = await this.callPush("push_product_variant", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "id")];
  }

  /**
   * Carton identities, through push_qr_master.
   *
   * Only the three fields the contract carries are sent. The opening state is NOT among them:
   * migration 006 writes PRODUCED / FACTORY itself, so there is no argument through which a
   * client could ask for another, and no factory is sent at all — carton identities are global
   * by the decision recorded in migration 005.
   */
  private async pushCartons(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();

    for (const envelope of envelopes) {
      const identity = readQrMasterPayload(envelope.payload);
      if (identity === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      byAggregate.set(identity.qrId, envelope);
      rows.push({
        qr_id: identity.qrId,
        product_variant_id: identity.productVariantId,
        created_at: identity.createdAt,
      });
    }

    const acks = envelopesWithUnreadablePayloads(byAggregate);
    if (rows.length === 0) return acks;

    const results = await this.callPush("push_qr_master", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "qr_id")];
  }

  /**
   * Production scans, through push_production_produced.
   *
   * The server checks the factory AND the workstation against this account's enrolment, and
   * writes event_type itself. The keys below are the column names migration 006 reads out of
   * the row object; the contract's own field names are camelCase and are mapped here, exactly
   * as the carton payload is.
   *
   * NOT CLAIMED BY THE DRAIN YET. SUPABASE_PUSHABLE_AGGREGATES still lists only QR_MASTER, so
   * nothing reaches this path in normal operation. It is here, and tested, so that enabling
   * production sync is a one-line decision rather than a piece of unwritten work.
   */
  private async pushScans(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();

    for (const envelope of envelopes) {
      const scan = readProductionProducedPayload(envelope.payload);
      if (scan === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      byAggregate.set(scan.eventId, envelope);
      rows.push({
        id: scan.eventId,
        qr_id: scan.qrId,
        product_variant_id: scan.productVariantId,
        event_ts_local: scan.occurredAt,
        event_date: scan.eventDate,
        event_hour: scan.eventHour,
        factory_id: scan.factoryId,
        workstation_id: scan.workstationId,
        operator_id: scan.operatorId,
        device_id: scan.deviceId,
        article_snapshot: scan.article,
        color_snapshot: scan.color,
        size_snapshot: scan.size,
        serial_snapshot: scan.serial,
        metadata_json: scan.metadataJson,
        created_at: scan.createdAt,
        source_app: scan.sourceApp,
      });
    }

    const acks = envelopesWithUnreadablePayloads(byAggregate);
    if (rows.length === 0) return acks;

    const results = await this.callPush("push_production_produced", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "id")];
  }

  /**
   * Raw-material label runs, through push_raw_material_qr_batch (cloud migration 012).
   *
   * LEASED: each row carries the lease epoch it was written under, and the cloud accepts it only
   * while that is still this computer's lease. A row without one is never claimed (outboxQueue.ts),
   * so the guard below is a backstop: it waits rather than being refused into the dead letters.
   */
  private async pushRuns(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();
    const waiting: SyncAck[] = [];

    for (const envelope of envelopes) {
      const run = readRawMaterialQrBatchPayload(envelope.payload);
      if (run === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      const leaseEpoch = envelope.leaseEpoch ?? null;
      if (leaseEpoch === null) {
        waiting.push(unstampedLeasedRow(envelope));
        continue;
      }
      byAggregate.set(run.batchId, envelope);
      rows.push({
        id: run.batchId,
        party_id: run.partyId,
        item_id: run.itemId,
        start_sequence: run.startSequence,
        end_sequence: run.endSequence,
        quantity: run.quantity,
        created_at: run.createdAt,
        created_by: run.createdBy,
        requested_by: run.requestedBy,
        lease_epoch: leaseEpoch,
      });
    }

    const acks = [...waiting, ...envelopesWithUnreadablePayloads(byAggregate)];
    if (rows.length === 0) return acks;
    const results = await this.callPush("push_raw_material_qr_batch", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "id")];
  }

  /**
   * Raw-material packets, through push_raw_material_qr (cloud migration 012). Leased, exactly as
   * runs are. Packing travels as a pair, or as two nulls on a packet printed before packing existed.
   */
  private async pushPackets(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();
    const waiting: SyncAck[] = [];

    for (const envelope of envelopes) {
      const packet = readRawMaterialQrPayload(envelope.payload);
      if (packet === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      const leaseEpoch = envelope.leaseEpoch ?? null;
      if (leaseEpoch === null) {
        waiting.push(unstampedLeasedRow(envelope));
        continue;
      }
      byAggregate.set(packet.qrId, envelope);
      rows.push({
        id: packet.qrId,
        batch_id: packet.batchId,
        party_id: packet.partyId,
        item_id: packet.itemId,
        sequence: packet.sequence,
        packing_quantity: packet.packingQuantity,
        packing_unit_id: packet.packingUnitId,
        created_at: packet.createdAt,
        lease_epoch: leaseEpoch,
      });
    }

    const acks = [...waiting, ...envelopesWithUnreadablePayloads(byAggregate)];
    if (rows.length === 0) return acks;
    const results = await this.callPush("push_raw_material_qr", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "id")];
  }

  /**
   * Raw-material stock movements, through push_stock_event (cloud migration 015). Leased under the
   * store lease, exactly as label runs are. Each carries balanceDelta, which the cloud checks only
   * for size against the quantity: the sign is the origin's to decide.
   */
  private async pushStockEvents(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();
    const waiting: SyncAck[] = [];

    for (const envelope of envelopes) {
      const event = readStockEventPayload(envelope.payload);
      if (event === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      const leaseEpoch = envelope.leaseEpoch ?? null;
      if (leaseEpoch === null) {
        waiting.push(unstampedLeasedRow(envelope));
        continue;
      }
      byAggregate.set(event.eventId, envelope);
      rows.push({
        id: event.eventId,
        item_id: event.itemId,
        event_type: event.eventType,
        quantity: event.quantity,
        unit_id: event.unitId,
        note: event.note,
        created_by: event.createdBy,
        created_at: event.createdAt,
        party_id: event.partyId,
        machine_program_id: event.machineProgramId,
        balance_delta: event.balanceDelta,
        lease_epoch: leaseEpoch,
      });
    }

    const acks = [...waiting, ...envelopesWithUnreadablePayloads(byAggregate)];
    if (rows.length === 0) return acks;
    const results = await this.callPush("push_stock_event", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "id")];
  }

  /**
   * Carton stock movements, through push_carton_stock_event (cloud migration 026). Leased under the
   * carton lease. The cloud checks the delta against the type and quantity, as this computer's reader
   * does, and keeps the gatepass and Manual Production ids as plain references.
   */
  private async pushCartonStockEvents(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byAggregate = new Map<string, SyncEnvelope>();
    const waiting: SyncAck[] = [];

    for (const envelope of envelopes) {
      const event = readCartonStockEventPayload(envelope.payload);
      if (event === null) {
        byAggregate.set(`!payload:${envelope.dedupeKey}`, envelope);
        continue;
      }
      const leaseEpoch = envelope.leaseEpoch ?? null;
      if (leaseEpoch === null) {
        waiting.push(unstampedLeasedRow(envelope));
        continue;
      }
      byAggregate.set(event.eventId, envelope);
      rows.push({
        id: event.eventId,
        product_variant_id: event.productVariantId,
        event_type: event.eventType,
        quantity: event.quantity,
        balance_delta: event.balanceDelta,
        location_type: event.locationType,
        location_id: event.locationId,
        created_by: event.createdBy,
        created_at: event.createdAt,
        manual_production_entry_id: event.manualProductionEntryId,
        gatepass_id: event.gatepassId,
        gatepass_line_id: event.gatepassLineId,
        reason: event.reason,
        sale_voucher_id: event.saleVoucherId,
        // A Stock Transfer's step (cloud 072): the cloud keeps each transfer's steps in order, and knows the writer by them.
        transfer_id: event.transfer?.transferId ?? null,
        transfer_line_id: event.transfer?.lineId ?? null,
        transfer_step: event.transfer?.step ?? null,
        transfer_direction: event.transfer?.direction ?? null,
        transfer_revision: event.transfer?.revision ?? null,
        // A showroom sale movement, out or back (cloud 073): at the showroom, under the showroom's lease.
        showroom_bill_id: event.showroomSale?.billId ?? null,
        showroom_bill_item_id: event.showroomSale?.itemId ?? null,
        lease_epoch: leaseEpoch,
      });
    }

    const acks = [...waiting, ...envelopesWithUnreadablePayloads(byAggregate)];
    if (rows.length === 0) return acks;
    const results = await this.callPush("push_carton_stock_event", held, rows);
    return [...acks, ...matchResults(results, byAggregate, "id")];
  }

  /**
   * Master-data revisions, through push_leased_record (cloud migration 013).
   *
   * LEASED like label runs: each carries the epoch it was written under. The answer names a record
   * by type AND id, and one batch can hold two revisions of the same record (edited twice between
   * passes is one mark, but a revision can be retried beside its successor), so answers are matched
   * to envelopes per key, in order.
   *
   * INSERTED, UPDATED and DUPLICATE are delivered. SUPERSEDED is delivered too: the cloud already
   * holds a newer revision of the record, so this one has nothing left to say.
   */
  private async pushLeasedRecords(held: ClaimHeld, envelopes: readonly SyncEnvelope[]): Promise<SyncAck[]> {
    const rows: Array<Record<string, unknown>> = [];
    const byKey = new Map<string, SyncEnvelope[]>();
    const acks: SyncAck[] = [];

    for (const envelope of envelopes) {
      const revision = readLeasedRecordPayload(envelope.aggregateType, envelope.payload);
      if (revision === null) {
        acks.push({ dedupeKey: envelope.dedupeKey, accepted: false, reason: "PAYLOAD_INCOMPLETE", failure: "REFUSED" });
        continue;
      }
      const leaseEpoch = envelope.leaseEpoch ?? null;
      if (leaseEpoch === null) {
        acks.push(unstampedLeasedRow(envelope));
        continue;
      }
      const key = `${envelope.aggregateType}:${revision.recordId}`;
      byKey.set(key, [...(byKey.get(key) ?? []), envelope]);
      rows.push({
        aggregate_type: envelope.aggregateType,
        record_id: revision.recordId,
        revision: revision.revision,
        deleted: revision.deleted,
        body: revision.body,
        lease_epoch: leaseEpoch,
      });
    }
    if (rows.length === 0) return acks;

    const results = await this.callPush("push_leased_record", held, rows);
    for (const result of results) {
      const key = `${String(result.aggregate_type ?? "")}:${String(result.record_id ?? "")}`;
      const envelope = byKey.get(key)?.shift();
      if (envelope === undefined) continue;
      const outcome = String(result.outcome ?? "");
      if (outcome === "INSERTED" || outcome === "UPDATED" || outcome === "DUPLICATE") {
        acks.push({ dedupeKey: envelope.dedupeKey, accepted: true });
        continue;
      }
      if (outcome === "SUPERSEDED") {
        acks.push({ dedupeKey: envelope.dedupeKey, accepted: true, superseded: true });
        continue;
      }
      // Every other refusal 013 gives is a verdict on the revision: NOT_LEASE_HOLDER (a lease lost, W.3),
      // REVISION_CONFLICT, RECORD_TOO_LARGE. Bounded, and visible as a dead letter.
      //
      // UNKNOWN_RECORD_TYPE is not: it means the cloud has not been given the migration that adds the type yet (028 for
      // the product master records and the stock documents). That is a deployment-order condition, like
      // QR_NOT_REGISTERED_YET, so the revision WAITS (transient) and goes once the migration is applied, instead of
      // spending its refusal budget and being parked.
      const reason = typeof result.reason === "string" ? result.reason : outcome || "REFUSED";
      acks.push({
        dedupeKey: envelope.dedupeKey,
        accepted: false,
        reason,
        failure: reason === "UNKNOWN_RECORD_TYPE" ? "TRANSIENT" : "REFUSED",
      });
    }
    return acks;
  }

  // ─── Leases ───────────────────────────────────────────────────────────────

  /**
   * Who holds each write lease, from current_leases() (cloud migration 011).
   *
   * A project without that function answers 404: not knowing is reported, not thrown, so carton
   * sync on such a project carries on exactly as before. A malformed answer is reported the same
   * way, and the caller keeps the cache it had -- a half-trusted answer about who may write is
   * worse than the last good one. Anything else (unreachable, refused) throws like every call.
   */
  async fetchLeases(): Promise<LeaseFetch> {
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/current_leases`,
        method: "POST",
        headers,
        body: "{}",
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }
    if (response.status === 404) return { ok: false, reason: "NOT_SUPPORTED" };
    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.text);
    } catch {
      return { ok: false, reason: "UNREADABLE" };
    }
    const leases = readDomainLeases(parsed);
    return leases === null ? { ok: false, reason: "UNREADABLE" } : { ok: true, leases };
  }

  // ─── Cloud accounts (cloud migrations 020, 021) ──────────────────────────

  /**
   * One account function, called as this enrolled device (accountsClient.ts names them and reads
   * their answers). Never throws: what went wrong is part of the answer, because the sign-in rules
   * turn on it (docs/41 section 4):
   *
   *   ANSWERED      the function ran. Its own refusals (WRONG_CREDENTIALS, ...) are in the answer.
   *   NOT_SUPPORTED 404: this project has no such function (before 020 or 021).
   *   REFUSED       the cloud was reached and said no to the CALL -- this device's own sign-in was
   *                 refused, or another 4xx. Final: never a reason to fall back to an offline check.
   *   UNREACHABLE   no answer at all, a timeout, or the service failing (5xx, 408, 429). The only
   *                 case where a cached check may be tried.
   *
   * The arguments carry passwords. Nothing here writes them anywhere: they go in the request body
   * and nowhere else, and a failure's message is the service's, redacted (redactSecrets).
   */
  async callAccountFunction(name: AccountFunctionName, args: Record<string, unknown>): Promise<AccountCall> {
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/${name}`,
        method: "POST",
        headers,
        body: JSON.stringify(args),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      if (error instanceof HttpError && isRefusalStatus(error.status)) return { kind: "REFUSED", message: redactSecrets(error.message) };
      return { kind: "UNREACHABLE", message: redactSecrets(error instanceof Error ? error.message : "the cloud could not be reached") };
    }
    if (response.status === 404) return { kind: "NOT_SUPPORTED" };
    if (response.status < 200 || response.status >= 300) {
      const message = redactSecrets(readServiceError(response.status, response.text).message);
      return isRefusalStatus(response.status) ? { kind: "REFUSED", message } : { kind: "UNREACHABLE", message };
    }
    try {
      const answer = asRow(JSON.parse(response.text) as unknown);
      return answer === null ? { kind: "UNREADABLE" } : { kind: "ANSWERED", answer };
    } catch {
      return { kind: "UNREADABLE" };
    }
  }

  // ─── Sync health (cloud migration 014) ───────────────────────────────────

  /**
   * Overwrites this computer's one row in device_sync_health. "NOT_SUPPORTED" when the project has
   * no report (404, before 014): the caller simply stops reporting there. Anything else unreachable
   * or refused throws, like every call.
   */
  async reportSyncHealth(report: SyncHealthReport): Promise<"REPORTED" | "NOT_SUPPORTED" | "REFUSED"> {
    const held = this.held;
    if (held === null) throw new SyncTransportError("this computer has not claimed its device identity");
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/report_sync_health`,
        method: "POST",
        headers,
        body: JSON.stringify({ p_epoch: held.epoch, p_holder: held.holder, p_report: report }),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }
    if (response.status === 404) return "NOT_SUPPORTED";
    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }
    const answer = parseJsonObject(response.text, "the health report answer was not readable");
    return answer.accepted === true ? "REPORTED" : "REFUSED";
  }

  /**
   * Every computer of this factory's last report, for the store PC's view of who is waiting on what.
   * Validated row by row (R25): a row that is not shaped like a report is left out, not guessed at.
   */
  async fetchFactorySyncHealth(): Promise<DeviceSyncHealth[]> {
    const query = new URLSearchParams({
      // Every column, so a project with signed_in (061) gives it and one without still answers.
      select: "*",
      order: "label.asc",
    });
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/device_sync_health?${query.toString()}`,
        method: "GET",
        headers,
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }
    if (response.status === 404) return [];
    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.text);
    } catch {
      throw new SyncTransportError("the sync health answer was not readable");
    }
    return Array.isArray(parsed) ? parsed.map(readDeviceSyncHealth).filter((row): row is DeviceSyncHealth => row !== null) : [];
  }

  /**
   * Every computer's hidden screens and the computer allowed to change them (cloud 062), validated
   * row by row (R25). "NOT_SUPPORTED" on a project without 062.
   */
  async fetchScreenPolicies(): Promise<ScreenPolicies | "NOT_SUPPORTED"> {
    const rows = await this.readTable("device_screen_policies", "device_id,hidden_screens,changed_at");
    if (rows === null) return "NOT_SUPPORTED";
    const controllers = (await this.readTable("screen_policy_controllers", "controller_device_id")) ?? [];
    const controller = asRow(controllers[0]);
    return {
      controllerDeviceId: typeof controller?.controller_device_id === "string" ? controller.controller_device_id : null,
      policies: rows.map(readScreenPolicy).filter((policy): policy is ScreenPolicy => policy !== null),
    };
  }

  /**
   * Replaces one computer's hidden screens (cloud 062). Only the factory's controller is accepted;
   * any other refusal is said by its reason. "NOT_SUPPORTED" on a project without 062.
   */
  async setDeviceHiddenScreens(deviceId: string, screens: readonly string[]): Promise<{ accepted: true } | { accepted: false; reason: string }> {
    return this.controllerChange("set_device_hidden_screens", { p_device_id: deviceId, p_screens: screens }, "the hidden screens answer was not readable");
  }

  /**
   * Every computer's site that was set (cloud 071), validated row by row (R25); a computer without a
   * row is a factory computer. "NOT_SUPPORTED" on a project without 071.
   */
  async fetchDeviceSites(): Promise<DeviceSite[] | "NOT_SUPPORTED"> {
    const rows = await this.readTable("device_sites", "device_id,site_id,changed_at");
    if (rows === null) return "NOT_SUPPORTED";
    return rows.map(readDeviceSite).filter((site): site is DeviceSite => site !== null);
  }

  /**
   * Sets one computer's site (cloud 071). Only the factory's controller is accepted; any other
   * refusal is said by its reason. "NOT_SUPPORTED" on a project without 071.
   */
  async setDeviceSite(deviceId: string, siteId: string): Promise<{ accepted: true } | { accepted: false; reason: string }> {
    return this.controllerChange("set_device_site", { p_device_id: deviceId, p_site_id: siteId }, "the site answer was not readable");
  }

  /**
   * Calls one of the controller's change functions (062, 071) as this computer's claim. The answer is
   * { accepted } or a refusal reason; "NOT_SUPPORTED" when the project lacks the function.
   */
  private async controllerChange(
    fn: string,
    args: Record<string, unknown>,
    unreadable: string
  ): Promise<{ accepted: true } | { accepted: false; reason: string }> {
    const held = this.held;
    if (held === null) throw new SyncTransportError("this computer has not claimed its device identity");
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/${fn}`,
        method: "POST",
        headers,
        body: JSON.stringify({ p_epoch: held.epoch, p_holder: held.holder, ...args }),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }
    if (response.status === 404) return { accepted: false, reason: "NOT_SUPPORTED" };
    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }
    const answer = parseJsonObject(response.text, unreadable);
    return answer.accepted === true ? { accepted: true } : { accepted: false, reason: typeof answer.reason === "string" ? answer.reason : "REFUSED" };
  }

  /**
   * Moves one domain's lease to one computer (cloud 068). Only the factory's controller is accepted, and only
   * when the current holder has proved it has nothing left to send, unless forced. "NOT_SUPPORTED" without 068.
   */
  async moveDomainLease(domain: string, deviceId: string, by: string, force: boolean): Promise<LeaseMoveAnswer> {
    const held = this.held;
    if (held === null) throw new SyncTransportError("this computer has not claimed its device identity");
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/move_domain_lease`,
        method: "POST",
        headers,
        body: JSON.stringify({ p_epoch: held.epoch, p_holder: held.holder, p_domain: domain, p_device_id: deviceId, p_by: by, p_force: force }),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }
    if (response.status === 404) return { accepted: false, reason: "NOT_SUPPORTED" };
    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }
    const answer = parseJsonObject(response.text, "the lease move answer was not readable");
    if (answer.accepted === true) return { accepted: true, unchanged: answer.unchanged === true };
    const reason = typeof answer.reason === "string" && LEASE_MOVE_REFUSALS.has(answer.reason) ? (answer.reason as LeaseMoveRefusal) : "REFUSED";
    const pending = wholeCount(answer.pending);
    return pending === null ? { accepted: false, reason } : { accepted: false, reason, pending };
  }

  /** Every row of a table this computer may read, or null when the project has no such table (404). */
  private async readTable(table: string, select: string): Promise<unknown[] | null> {
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/${table}?${new URLSearchParams({ select }).toString()}`,
        method: "GET",
        headers,
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }
    if (response.status === 404) return null;
    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.text);
    } catch {
      throw new SyncTransportError(`the ${table} answer was not readable`);
    }
    return Array.isArray(parsed) ? parsed : [];
  }

  /** One RPC call carrying the claim. Throws, so the drain gives the whole batch back. */
  private async callPush(
    rpc: string,
    held: ClaimHeld,
    rows: ReadonlyArray<Record<string, unknown>>
  ): Promise<Array<Record<string, unknown>>> {
    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/rpc/${rpc}`,
        method: "POST",
        headers,
        body: JSON.stringify({ p_epoch: held.epoch, p_holder: held.holder, p_rows: rows }),
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }

    if (response.status < 200 || response.status >= 300) {
      const failure = readServiceError(response.status, response.text);
      // A superseded or revoked claim invalidates the PASS, not the events in it. Thrown so
      // the drain hands every claimed row back as undeliverable.
      const kind = classify(failure);
      if (kind === "TRANSIENT") throw asTransportError(failure);
      // A REFUSED CALL IS SAID OUT LOUD. The kind travels on the error, because the drain
      // settles every row in the batch from it: without this the refusal was invisible there
      // and a call the service will never accept was retried without limit. A bare HttpError
      // used to be thrown here, which the drain could only read as TRANSIENT.
      throw new SyncTransportError(redactSecrets(failure.message), kind);
    }

    const answer = parseJsonObject(response.text, "the push answer was not readable");
    const results = answer.results;
    if (!Array.isArray(results)) throw new SyncTransportError("the push answer carried no results");
    return results.map((entry) => {
      const row = asRow(entry);
      if (row === null) throw new SyncTransportError("a push result was not a row");
      return row;
    });
  }

  // ─── Pull ─────────────────────────────────────────────────────────────────

  async fetchChanges(afterSeq: number, limit: number): Promise<SyncChange[]> {
    const query = new URLSearchParams({
      select: "seq,dedupe_key,aggregate_type,aggregate_id,operation,payload,origin_device_id,logged_at",
      seq: `gt.${String(afterSeq)}`,
      order: "seq.asc",
      limit: String(limit),
    });

    let response;
    try {
      response = await this.authedRequest((headers) => ({
        url: `${this.base()}/rest/v1/sync_event_log?${query.toString()}`,
        method: "GET",
        headers,
        timeoutMs: this.options.timeoutMs,
      }));
    } catch (error) {
      throw asTransportError(error);
    }

    if (response.status < 200 || response.status >= 300) {
      throw asTransportError(readServiceError(response.status, response.text));
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(response.text);
    } catch {
      throw new SyncTransportError("the answer was not readable");
    }
    if (!Array.isArray(parsed)) throw new SyncTransportError("the answer was not a list of changes");

    return parsed.map((entry) => {
      const row = asRow(entry);
      if (row === null) throw new SyncTransportError("a change was not a row");
      const seq = Number(row.seq);
      if (!Number.isFinite(seq)) throw new SyncTransportError("a change had no position");
      const payload = asRow(row.payload);
      if (payload === null) throw new SyncTransportError("a change had no payload");

      const envelope: SyncEnvelope = {
        dedupeKey: String(row.dedupe_key ?? ""),
        aggregateType: String(row.aggregate_type ?? ""),
        aggregateId: String(row.aggregate_id ?? ""),
        operation: row.operation === "UPDATE" ? "UPDATE" : "INSERT",
        payload,
        // A carton identity carries no device: qr_master has no column for one. CLOUD_ORIGIN names
        // where this copy came from, and nothing decides anything from it.
        originDeviceId: typeof row.origin_device_id === "string" && row.origin_device_id !== "" ? row.origin_device_id : CLOUD_ORIGIN,
        createdAt: String(row.logged_at ?? ""),
      };
      return { seq, envelope };
    });
  }

  // ─── Shared ───────────────────────────────────────────────────────────────

  private base(): string {
    return this.options.url.replace(/\/+$/, "");
  }

  private async headers(): Promise<Record<string, string>> {
    const token = await this.options.auth.accessToken();
    return {
      apikey: this.options.anonKey,
      authorization: `Bearer ${token}`,
    };
  }

  /**
   * One request, and — if the service rejects the token — one more with a fresh one.
   *
   * A cached token can be rejected while this side still believes it is valid: the device
   * account was revoked or disabled, or the clocks disagree. Without this, every retry presented
   * the same rejected token and the event could never go through however long it waited.
   *
   * Exactly one retry, driven by a flag rather than by calling itself, so a service answering
   * 401 to everything costs two requests and not a stack overflow. A second 401 is left as a
   * transient failure: the account may be re-enabled, and nothing is parked for it.
   */
  private async authedRequest(
    build: (headers: Record<string, string>) => Parameters<typeof requestJson>[0]
  ): Promise<JsonResponse> {
    let refreshed = false;
    for (;;) {
      const response = await requestJson(build(await this.headers()));
      this.readClock(response);
      if (response.status !== 401 || refreshed) return response;
      // Throw the token away and sign in again from the credentials.
      this.options.auth.signOut();
      refreshed = true;
    }
  }

  /** Only a good reply counts: an error page may come from a proxy, with a clock of its own. */
  private readClock(response: JsonResponse): void {
    if (response.status < 200 || response.status >= 300) return;
    const skew = measureClockSkew(response.serverDate, (this.options.now ?? Date.now)());
    if (skew !== null) this.latestClockSkewMs = skew;
  }
}

/**
 * What kind of failure this was.
 *
 * ONLY A RECOGNISED POSTGRESQL ERROR CODE COUNTS AS A REFUSAL. Everything else is treated as
 * undeliverable, so it waits instead of being parked. That matters because an answer this code
 * cannot read is not evidence against the event: a mistyped URL, a captive portal, a proxy
 * returning an HTML 400, or a PostgREST version wording things differently would all otherwise
 * be read as "the service refused this carton" and park perfectly good work.
 *
 * The named codes are the ones that will say exactly the same thing next time:
 *   23503 foreign key violation   -- the product is not in the cloud yet
 *   23514 check violation         -- a value the schema refuses
 *   42501 insufficient privilege  -- Row Level Security said no, e.g. the device is not enrolled
 */
function classify(error: HttpError): FailureKind {
  // CHECKED BEFORE THE CODE, and the order is the whole point. Migration 006 raises these with
  // errcode 42501, which is in the list below -- so without this a revoked or superseded device
  // would spend the refusal budget of every carton it was holding and park the lot. None of
  // them says anything about the event: they say this computer may not write right now.
  if (CLAIM_REFUSALS.has(error.message.trim())) return "TRANSIENT";
  if (error.code !== undefined && PERMANENT_CODES.has(error.code)) return "REFUSED";
  return "TRANSIENT";
}

/**
 * For cloud accounts: a 4xx is the cloud saying no to the call, final. 408 and 429 are the cloud
 * being unable to answer now, like a 5xx or no answer at all (callAccountFunction).
 */
const isRefusalStatus = (status: number): boolean => status >= 400 && status < 500 && status !== 408 && status !== 429;

const wholeCount = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** One device_sync_health row, validated, or null. */
function readDeviceSyncHealth(value: unknown): DeviceSyncHealth | null {
  const row = asRow(value);
  if (row === null || typeof row.device_id !== "string" || typeof row.label !== "string" || typeof row.reported_at !== "string") return null;
  const counts = [row.waiting, row.stuck, row.stale, row.dead_letters, row.unsent_marks].map(wholeCount);
  if (counts.some((count) => count === null)) return null;
  const [waiting, stuck, stale, deadLetters, unsentMarks] = counts as number[];
  const sample = (Array.isArray(row.sample) ? row.sample : [])
    .map(asRow)
    .filter((item): item is Record<string, unknown> => item !== null)
    .filter((item) => typeof item.subject === "string" && typeof item.waitingFor === "string" && typeof item.since === "string")
    .map((item) => ({
      subject: String(item.subject),
      waitingFor: String(item.waitingFor),
      since: String(item.since),
      ...(typeof item.needs === "string" ? { needs: item.needs } : {}),
    }));
  return {
    deviceId: row.device_id,
    label: row.label,
    reportedAt: row.reported_at,
    waiting: waiting ?? 0,
    stuck: stuck ?? 0,
    stale: stale ?? 0,
    deadLetters: deadLetters ?? 0,
    unsentMarks: unsentMarks ?? 0,
    oldestWaitingSince: typeof row.oldest_waiting_since === "string" ? row.oldest_waiting_since : null,
    sample,
    signedIn: readSignedIn(row.signed_in),
    outboxPending: wholeCount(row.outbox_pending),
  };
}

/** The signed_in list (cloud 061), item by item; null when the row has none at all. */
function readSignedIn(value: unknown): SignedInAccount[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .map(asRow)
    .filter((item): item is Record<string, unknown> => item !== null)
    .filter((item) => typeof item.username === "string" && item.username.trim() !== "" && typeof item.active === "boolean")
    .map((item) => {
      const account = { username: String(item.username).trim(), active: item.active === true };
      if (!Array.isArray(item.screens)) return account;
      const screens = item.screens.filter((screen): screen is string => typeof screen === "string" && SCREEN_ID.test(screen));
      return { ...account, screens: screens.slice(0, MOST_SCREENS) };
    });
}

/** A JSON object body, or a transport error naming what was unreadable. */
function parseJsonObject(text: string, complaint: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SyncTransportError(complaint);
  }
  const row = asRow(parsed);
  if (row === null) throw new SyncTransportError(complaint);
  return row;
}

/** A payload this side could not read is the sender's fault, and saying so again will not help. */
function envelopesWithUnreadablePayloads(byAggregate: Map<string, SyncEnvelope>): SyncAck[] {
  const acks: SyncAck[] = [];
  for (const [key, envelope] of byAggregate) {
    if (!key.startsWith("!payload:")) continue;
    acks.push({ dedupeKey: envelope.dedupeKey, accepted: false, reason: "PAYLOAD_INCOMPLETE", failure: "REFUSED" });
  }
  return acks;
}

/**
 * One ack per row the server answered for, and NOTHING for a row it did not mention.
 *
 * DUPLICATE counts as accepted: the carton is in the cloud, which is the only thing the queue
 * was waiting to learn. REFUSED is bounded, exactly as a 23503 was before -- the service looked
 * at this event and said no for a reason an operator has to fix.
 */
function matchResults(
  results: ReadonlyArray<Record<string, unknown>>,
  byAggregate: Map<string, SyncEnvelope>,
  idKey: string
): SyncAck[] {
  const acks: SyncAck[] = [];
  for (const result of results) {
    const id = typeof result[idKey] === "string" ? (result[idKey] as string) : "";
    const envelope = byAggregate.get(id);
    if (envelope === undefined) continue;
    const outcome = String(result.outcome ?? "");
    if (outcome === "INSERTED" || outcome === "DUPLICATE") {
      acks.push({ dedupeKey: envelope.dedupeKey, accepted: true });
      continue;
    }
    const reason = typeof result.reason === "string" ? result.reason : outcome || "REFUSED";
    acks.push({
      dedupeKey: envelope.dedupeKey,
      accepted: false,
      reason,
      // WAITING IS NOT REFUSING. Every reason push_production_produced can give is a verdict on
      // the event -- wrong factory, wrong workstation, wrong device, an unknown product or
      // operator -- except one: QR_NOT_REGISTERED_YET says the carton has not arrived YET. That
      // is a prerequisite, not a fault, and it resolves itself the moment the identity lands.
      //
      // Bounded, it parked good scans after five passes: leaseBatch now sends identities first,
      // so this should not arise, but "should not" is not a guarantee at a batch boundary or
      // after an interrupted pass. TRANSIENT keeps such a scan waiting instead of losing it,
      // which is the same reading the pull side already takes (applyEnvelope returns
      // permanent: false for exactly this case).
      failure: TRANSIENT_PUSH_REASONS.has(reason) ? "TRANSIENT" : "REFUSED",
    });
  }
  return acks;
}

/**
 * Per-row refusals that mean "not yet", not "no".
 *
 * Deliberately a closed list. Anything the service invents later is REFUSED and bounded, because
 * an unrecognised reason must stop visibly in the dead-letter queue rather than retry for ever.
 */
const TRANSIENT_PUSH_REASONS = new Set(["QR_NOT_REGISTERED_YET", "RUN_NOT_REGISTERED_YET"]);

/**
 * A leased row with no lease epoch: waits, never refused. The drain does not claim such rows, so
 * this is a backstop, and it must not spend the row's bounded refusal budget if it is ever reached.
 */
const unstampedLeasedRow = (envelope: SyncEnvelope): SyncAck => ({
  dedupeKey: envelope.dedupeKey,
  accepted: false,
  reason: "NO_LEASE_EPOCH",
  failure: "TRANSIENT",
});

const asTransportError = (error: unknown): SyncTransportError =>
  error instanceof SyncTransportError
    ? error
    : new SyncTransportError(redactSecrets(error instanceof Error ? error.message : "the cloud could not be reached"));
