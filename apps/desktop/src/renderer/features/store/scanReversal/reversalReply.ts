// What reverseStoreScans answers, checked at the boundary (R25): how many packets were taken off and how many are left,
// or why nothing was changed. Anything malformed is a failure the screen shows.

import { copy } from "../../../config/copy";

export type ReversalReply = { accepted: true; reversed: number; remaining: number } | { accepted: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

export const parseReversalReply = (value: unknown): ReversalReply => {
  if (!isRecord(value)) return { accepted: false, reason: copy.scanReversal.failed };
  if (value.accepted === true && isCount(value.reversed) && isCount(value.remaining)) {
    return { accepted: true, reversed: value.reversed, remaining: value.remaining };
  }
  const reason = typeof value.reason === "string" && value.reason.trim() !== "" ? value.reason : copy.scanReversal.failed;
  return { accepted: false, reason };
};
