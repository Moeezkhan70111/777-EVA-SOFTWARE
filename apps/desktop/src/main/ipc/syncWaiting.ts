// What this computer, and every other computer of the factory, is waiting on -- so a wait is never
// silent (docs/37, the stock-screen slice; owner decision 2026-10-25, points 3 to 5).
//
//   getSyncWaiting          this computer's waits, with their tiers and the material each leaves
//                           incomplete. Local SELECTs only. Every signed-in user: the stock screen
//                           marks its rows from it.
//   getFactorySyncHealth    every computer's last report (cloud migration 014), read through the
//                           pass's own signed-in transport. Administrators.
//   getConnectedComputers   every computer that syncs, with the write rights (leases) each holds,
//                           for the Profile page. Administrators.
//   moveComputerLease       moves one write lease to one computer, from PC1 (cloud 068). Administrators.
//   sendMasterRecordAgain   marks one master record so the next pass sends a new revision of it --
//                           the fix for a record another computer waits for and never received. A
//                           master-data write: leased (leaseChannels.ts), so only the holder may.

import { ipcMain } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import type { IpcContext } from "./context";
import { rejection } from "../authorize";
import { moveLease, readDeviceSites, readFactorySyncHealth, readScreenPolicies, writeDeviceSite, writeHiddenScreens } from "../cloudSyncPass";
import { LEASE_DOMAIN, SITE, SITES, type LeaseDomain } from "@erp/domain";
import { ownSite } from "../ownSite";
import { connectedComputers } from "../connectedComputers";
import {
  PREVIEW_COMPUTERS_ENV, previewComputers, previewLeases, previewMoveLease, previewOwnHiddenScreens, setPreviewHiddenScreens, setPreviewSite,
} from "../connectedComputersPreview";
import { announceDataChanged } from "../dataChanged";
import { DATA_KIND } from "../../shared/dataChange";

/** "TYPE:id", as a wait names the record that would end it. */
const RECORD_KEY = /^([A-Z_]+):(.+)$/;

const SEND_AGAIN_REFUSED: Readonly<Record<string, string>> = {
  UNKNOWN_TYPE: "Only master data (materials, categories, units, parties, machines) can be sent again.",
  NOT_HERE: "This computer does not have that record, so it has nothing to send.",
  NO_LEASE: "This computer does not know the master-data lease yet. Sync once, then try again.",
  LOCAL_STOCK_DATA: "This is local test stock data from before Carton Cloud was activated on this computer. It is never sent to the cloud.",
  CARTON_CLOUD_NOT_ACTIVE: "Carton Cloud is not active on this computer, so no gatepass, bill, cash voucher or Manual Production entry is sent.",
};

/** Why the cloud refused a change of hidden screens, for the person who asked. */
const HIDE_REFUSED: Readonly<Record<string, string>> = {
  NOT_CONTROLLER: "Only PC1 can hide screens on the computers. This computer is not the one the cloud names.",
  UNKNOWN_DEVICE: "The cloud does not know that computer any more.",
  SCREENS_UNREADABLE: "The list of screens was not readable. Nothing was changed.",
  NOT_SUPPORTED: "The cloud is not ready to hide screens yet (cloud update 062).",
};

/** Why the cloud refused a change of site (071), for the person who asked. */
const SITE_REFUSED: Readonly<Record<string, string>> = {
  NOT_CONTROLLER: "Only PC1 can change a computer's site. This computer is not the one the cloud names.",
  UNKNOWN_DEVICE: "The cloud does not know that computer any more.",
  UNKNOWN_SITE: "The cloud does not know that site.",
  CONTROLLER_STAYS_FACTORY: "PC1 controls the other computers, so it stays a factory computer.",
  HOLDS_FACTORY_WORK: "This computer still holds factory work. Move its work to another computer first, then make it a showroom computer.",
  NOT_SUPPORTED: "The cloud is not ready for sites yet (cloud update 071).",
};

/** Why the cloud refused to move a lease (068), for the administrator who asked. */
const MOVE_REFUSED: Readonly<Record<string, string>> = {
  NOT_CONTROLLER: "Only PC1 can move write rights. This computer is not the one the cloud names.",
  NOT_AN_ACTIVE_DEVICE: "That computer is not an active, enrolled computer of this factory, so it cannot be given write rights.",
  UNKNOWN_DOMAIN: "The cloud does not have that right yet. It needs its cloud update first.",
  HOLDER_NOT_REPORTED: "The computer that writes it now has not told the cloud lately that it has sent everything (it is off, offline, or on an older version).",
  NOT_SUPPORTED: "The cloud is not ready to move write rights yet (cloud update 068).",
};

/** The holder has not proved it sent everything: moving anyway is the administrator's call. */
const FORCEABLE: ReadonlySet<string> = new Set(["HOLDER_HAS_UNSENT", "HOLDER_NOT_REPORTED"]);

function moveRefusal(reason: string, pending: number | undefined): string {
  if (reason === "HOLDER_HAS_UNSENT") {
    return `The computer that writes it now still has ${pending ?? "some"} change(s) to send. Wait for it to sync, then try again.`;
  }
  return MOVE_REFUSED[reason] ?? `The cloud refused the move (${reason}).`;
}

/** { domain, deviceId, force } from the renderer, checked; null when it is not one. */
function readMoveRequest(value: unknown): { domain: LeaseDomain; deviceId: string; force: boolean } | null {
  if (typeof value !== "object" || value === null) return null;
  const { domain, deviceId, force } = value as Record<string, unknown>;
  const domains: readonly string[] = Object.values(LEASE_DOMAIN);
  if (typeof domain !== "string" || !domains.includes(domain)) return null;
  if (typeof deviceId !== "string" || deviceId.trim() === "" || typeof force !== "boolean") return null;
  return { domain: domain as LeaseDomain, deviceId, force };
}

/** Development copies started with ERP_PREVIEW_COMPUTERS=1 show samples; an installed copy never does. */
async function previewMode(): Promise<boolean> {
  if (process.env[PREVIEW_COMPUTERS_ENV] !== "1") return false;
  const { app } = await import("electron");
  return !app.isPackaged;
}

/** Exactly what these handlers need, like DeadLetterContext. */
export interface SyncWaitingContext {
  db: Pick<IpcContext["db"], "db" | "markRecordToSendAgain">;
  logger: Pick<IpcContext["logger"], "log">;
  authorizer: Pick<IpcContext["authorizer"], "requireUser" | "requireAdmin">;
  deviceId: string;
}

export function registerSyncWaitingHandlers(ctx: SyncWaitingContext): void {
  const { db, logger, authorizer, deviceId } = ctx;

  ipcMain.handle(IPC.getSyncWaiting, async (event) => {
    try {
      authorizer.requireUser(event);
    } catch (error) {
      return rejection(error, "What this computer is waiting on could not be read.");
    }
    const sync = await import("@erp/sync");
    const summary = sync.waitingSummary(db.db, Date.now());
    // Whether the material a wait leaves incomplete is here at all: one that is not is missing
    // from the stock list entirely, so the stock screen lists it above the table.
    const material = db.db.prepare("SELECT 1 AS here FROM inventory_items WHERE id = ?");
    const entries = summary.entries.map((entry) => ({
      ...entry,
      itemHere: entry.itemId === null ? null : material.get(entry.itemId) !== undefined,
    }));
    return {
      accepted: true as const,
      value: {
        ...summary,
        entries,
        unsentMarks: sync.unsentMarkCount(db.db),
        deadLetters: sync.outboxCounts(db.db).DEAD_LETTER,
      },
    };
  });

  ipcMain.handle(IPC.getFactorySyncHealth, async (event) => {
    try {
      authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, "The other computers' reports could not be read.");
    }
    try {
      const devices = await readFactorySyncHealth();
      if (devices === null) return { accepted: false as const, reason: "This computer has not reached the cloud yet. Sync once, then look again." };
      return { accepted: true as const, value: devices };
    } catch (error) {
      return rejection(error, "The other computers' reports could not be read.");
    }
  });

  ipcMain.handle(IPC.getConnectedComputers, async (event) => {
    try {
      authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, "The connected computers could not be read.");
    }
    if (await previewMode()) {
      return { accepted: true as const, value: { computers: previewComputers(deviceId), canHideScreens: true, canMoveLeases: true, leases: previewLeases(deviceId), canChangeSites: true } };
    }
    try {
      const reports = await readFactorySyncHealth();
      if (reports === null) return { accepted: false as const, reason: "This computer has not reached the cloud yet. Sync once, then look again." };
      const sync = await import("@erp/sync");
      const leases = Object.values(LEASE_DOMAIN).flatMap((domain) => {
        const lease = sync.cachedLease(db.db, domain);
        return lease === null ? [] : [lease];
      });
      const policies = await readScreenPolicies();
      const supported = policies !== null && policies !== "NOT_SUPPORTED";
      const hidden = supported ? new Map(policies.policies.map((policy) => [policy.deviceId, policy.hiddenScreens])) : null;
      // The controller that hides screens (062) is the one that moves leases (068); the cloud checks both.
      const controller = supported && policies.controllerDeviceId === deviceId;
      const siteRows = await readDeviceSites();
      const sites = Array.isArray(siteRows) ? new Map(siteRows.map((row) => [row.deviceId, row.siteId])) : null;
      return {
        accepted: true as const,
        value: {
          computers: connectedComputers(reports, leases, deviceId, hidden, sites),
          canHideScreens: controller,
          canMoveLeases: controller,
          canChangeSites: controller && sites !== null,
          leases: leases.map((lease) => ({ domain: lease.domain, holderDeviceId: lease.holderDeviceId, holderLabel: lease.holderLabel })),
        },
      };
    } catch (error) {
      return rejection(error, "The connected computers could not be read.");
    }
  });

  // The pages hidden on this computer, as PC1 set them: every signed-in user, because the sidebar,
  // Home and the page guard all follow it. Read from this computer's own copy, offline too.
  ipcMain.handle(IPC.getHiddenScreens, async (event) => {
    try {
      authorizer.requireUser(event);
    } catch {
      return [];
    }
    if (await previewMode()) return previewOwnHiddenScreens(deviceId);
    const sync = await import("@erp/sync");
    return sync.keptHiddenScreens(db.db);
  });

  // This computer's site: a showroom computer opens with the showroom's screens only. Kept locally, offline too.
  ipcMain.handle(IPC.getOwnSite, async (event) => {
    try {
      authorizer.requireUser(event);
    } catch {
      return SITE.FACTORY;
    }
    return ownSite(db);
  });

  ipcMain.handle(IPC.setComputerHiddenScreens, async (event, target?: unknown, screens?: unknown) => {
    let admin;
    try {
      admin = authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, "The screens could not be changed.");
    }
    const sync = await import("@erp/sync");
    const list = sync.readScreenList(screens);
    if (typeof target !== "string" || target.trim() === "" || list === null) {
      return { accepted: false as const, reason: "Choose the computer and the screens to hide." };
    }
    if (await previewMode()) {
      setPreviewHiddenScreens(target, list);
      if (target === deviceId) announceDataChanged([DATA_KIND.SCREENS]);
      return { accepted: true as const };
    }
    try {
      const answer = await writeHiddenScreens(target, list);
      if (answer === null) return { accepted: false as const, reason: "This computer has not reached the cloud yet. Sync once, then try again." };
      if (!answer.accepted) return { accepted: false as const, reason: HIDE_REFUSED[answer.reason] ?? `The cloud refused the change (${answer.reason}).` };
      if (target === deviceId && sync.keepHiddenScreens(db.db, list)) announceDataChanged([DATA_KIND.SCREENS]);
      logger.log({
        module: "sync", severity: "INFO", operation: "hide-screens", deviceId, userId: admin.id,
        message: `${admin.username} set the hidden screens of ${target}: ${list.join(", ") || "none"}`,
      });
      return { accepted: true as const };
    } catch (error) {
      return rejection(error, "The screens could not be changed. Check the internet and try again.");
    }
  });

  ipcMain.handle(IPC.moveComputerLease, async (event, request?: unknown) => {
    let admin;
    try {
      admin = authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, "The write right could not be moved.");
    }
    const move = readMoveRequest(request);
    if (move === null) return { accepted: false as const, reason: "Choose the right and the computer to give it to." };
    if (await previewMode()) {
      previewMoveLease(move.domain, move.deviceId);
      return { accepted: true as const };
    }
    try {
      const answer = await moveLease(db, { ...move, by: admin.username });
      if (answer === null) return { accepted: false as const, reason: "This computer has not reached the cloud yet. Sync once, then try again." };
      if (!answer.accepted) {
        return { accepted: false as const, reason: moveRefusal(answer.reason, answer.pending), canForce: FORCEABLE.has(answer.reason) };
      }
      logger.log({
        module: "sync", severity: move.force ? "WARNING" : "INFO", operation: "move-lease", deviceId, userId: admin.id,
        message: `${admin.username} moved ${move.domain} to ${move.deviceId}${move.force ? " (forced: the holder had not proved it sent everything)" : ""}${answer.unchanged ? " (it already held it)" : ""}`,
      });
      return { accepted: true as const };
    } catch (error) {
      return rejection(error, "The write right could not be moved. Check the internet and try again.");
    }
  });

  // A computer's site (docs/65 phase 1), from PC1: the cloud accepts it from the controller only and
  // refuses a showroom site for a computer holding factory work. No ERP record changes.
  ipcMain.handle(IPC.setComputerSite, async (event, target?: unknown, site?: unknown) => {
    let admin;
    try {
      admin = authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, "The site could not be changed.");
    }
    const chosen = SITES.find((known) => known === site);
    if (typeof target !== "string" || target.trim() === "" || chosen === undefined) {
      return { accepted: false as const, reason: "Choose the computer and its site." };
    }
    if (await previewMode()) {
      setPreviewSite(target, chosen);
      return { accepted: true as const };
    }
    try {
      const answer = await writeDeviceSite(target, chosen);
      if (answer === null) return { accepted: false as const, reason: "This computer has not reached the cloud yet. Sync once, then try again." };
      if (!answer.accepted) return { accepted: false as const, reason: SITE_REFUSED[answer.reason] ?? `The cloud refused the change (${answer.reason}).` };
      logger.log({
        module: "sync", severity: "INFO", operation: "set-site", deviceId, userId: admin.id,
        message: `${admin.username} set the site of ${target}: ${chosen}`,
      });
      return { accepted: true as const };
    } catch (error) {
      return rejection(error, "The site could not be changed. Check the internet and try again.");
    }
  });

  ipcMain.handle(IPC.sendMasterRecordAgain, (event, recordKey?: unknown) => {
    let admin;
    try {
      admin = authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, "The record could not be sent again.");
    }
    const match = typeof recordKey === "string" ? RECORD_KEY.exec(recordKey.trim()) : null;
    if (match === null) return { accepted: false as const, reason: "Choose the record to send again." };
    const [, type = "", recordId = ""] = match;

    const outcome = db.markRecordToSendAgain(type, recordId, new Date().toISOString());
    logger.log({
      module: "sync",
      severity: outcome === "MARKED" ? "WARNING" : "INFO",
      operation: "send-record-again",
      deviceId,
      userId: admin.id,
      message: `${admin.username} asked to send ${type} ${recordId} again: ${outcome}`,
    });
    if (outcome !== "MARKED") return { accepted: false as const, reason: SEND_AGAIN_REFUSED[outcome] ?? outcome };
    return { accepted: true as const };
  });
}
