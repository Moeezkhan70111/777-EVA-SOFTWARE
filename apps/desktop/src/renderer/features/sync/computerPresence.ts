// Whether a computer is on, from when it last reported to the cloud. A syncing computer reports at
// least every 15 minutes (cloud migration 014's keepalive), so one silent for longer than this is
// off or offline. A presentation rule only: it decides nothing about who may write.

export const ONLINE_WITHIN_MS = 20 * 60 * 1000;

export type ComputerPresence = "ONLINE" | "OFFLINE" | "NEVER";

export function computerPresence(lastSeenAt: string | null, nowMs: number): ComputerPresence {
  if (lastSeenAt === null) return "NEVER";
  const seen = Date.parse(lastSeenAt);
  if (Number.isNaN(seen)) return "NEVER";
  return nowMs - seen <= ONLINE_WITHIN_MS ? "ONLINE" : "OFFLINE";
}
