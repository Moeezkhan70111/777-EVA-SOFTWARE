import { useCallback, useEffect, useState } from "react";
import { STORE_DIRECTION, type StoreDirection } from "@erp/domain";
import { useDesktopApi } from "../../../hooks/useDesktopApi";
import { copy } from "../../../config/copy";
import { parseReversalReply, type ReversalReply } from "./reversalReply";

// The packets still on one scanned session, and taking some or all of them back (store scan reversals, local 139).
// The packets come from the same session summary the printed receipt and slip use, so the screen and the paper agree.

export interface SessionPacket {
  eventId: string;
  qrId: string;
  itemDisplayName: string;
  quantity: number;
  unitCode: string;
  at: string;
}

export interface ScanSessionRef {
  direction: StoreDirection;
  sessionId: string;
  /** RMI-000012 or RMO-000042. */
  code: string;
  partyName: string | null;
  startedAt: string;
}

export const useScanSessionPackets = (session: ScanSessionRef, token?: string) => {
  const api = useDesktopApi();
  const [packets, setPackets] = useState<SessionPacket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (session.direction === STORE_DIRECTION.OUT) {
        const summary = await api.getRawMaterialIssueSessionSummary(session.sessionId);
        setPackets((summary?.scans ?? []).map((scan) => ({ ...scan, at: scan.issuedAt })));
      } else {
        const summary = await api.getRawMaterialReceivingSessionSummary(session.sessionId);
        setPackets((summary?.scans ?? []).map((scan) => ({ ...scan, at: scan.receivedAt })));
      }
    } catch {
      setError(copy.scanReversal.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [api, session.direction, session.sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Takes back the named packets, or every packet when null. */
  const reverse = useCallback(
    async (eventIds: string[] | null): Promise<ReversalReply> => {
      const sent = api
        .reverseStoreScans({ direction: session.direction, sessionId: session.sessionId, eventIds }, { token })
        .catch((cause: unknown) => ({ accepted: false, reason: cause instanceof Error ? cause.message : "" }));
      return parseReversalReply(await sent);
    },
    [api, session.direction, session.sessionId, token]
  );

  return { packets, loading, error, reload: load, reverse };
};
