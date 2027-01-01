import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDesktopApi } from "../hooks/useDesktopApi";
import type { Party, RawMaterialIssueResult, RawMaterialIssueSession, RawMaterialIssueSessionSummary } from "../types/desktopApi";
import { PartyTypeBadge } from "../features/parties/PartyTypeBadge";
import { partyOption } from "../features/parties/partyOption";
import { SearchableCombobox } from "../components/shared/SearchableCombobox";
import { PersonIcon } from "../features/store/StoreIcons";
import { StateView } from "../components/shared/StateView";
import { StepHeading } from "../components/shared/StepHeading";
import type { AppRoute } from "../app/routes";
import { useNotifications } from "../state/NotificationsContext";
import { playScanSound } from "../utils/playScanSound";
import { copy } from "../config/copy";
import { printIssueSlip } from "../features/rawMaterial/issueSlip";
import { printAndAnnounce } from "../features/rawMaterial/storeVoucher";
import { StorePrintButton } from "../features/store/StorePrintButton";
import { formatDateTime } from "../utils/dates";
import { isCompleteQr, sanitizeScanInput } from "../utils/qr";
import { ISSUE_SESSION_KIND, LEASE_DOMAIN, isMachineProgramCodeScan, isValidRawMaterialQrId, issueSessionPartyTypes, type IssueSessionKind } from "@erp/domain";
import { LeasedStation } from "../features/store/LeasedStation";
import { LockedParty } from "../features/store/LockedParty";
import { ScanPartyHeader } from "../features/store/ScanPartyHeader";
import { ScanSessionButton } from "../features/store/ScanSessionButton";
import { materialScanRow, sessionGroups } from "../features/rawMaterial/sessionGroups";
import { quantityFigure, quantityTotalLine } from "../features/rawMaterial/storeVoucher";
import { ReaderStation } from "../features/store/ReaderStation";
import type { StationStatus } from "../features/store/page/stationStatus";
import {
  LastScanCard,
  PlusIcon,
  RecentScansCard,
  RecentScansList,
  SCAN_STATION_CSS,
  ScanPanel,
  SessionCard,
  SessionGroupsCard,
  StationBlocked,
  StationToolbar,
} from "../features/scanStation/scanStation";
import type { ScanStationFeedback, StationScanRow } from "../features/scanStation/scanStation";

// Raw Material Output — issuing packets out of the store to the section that consumes them.
//
// The mirror of Raw Material Input, on the same station (features/scanStation). Since 0.3.6 the
// storekeeper first chooses WHO the packets are going to — a supplier or a contractor — the way
// Raw Material Input names its supplier, and every scan goes to that party until another is
// chosen. The session still opens by itself: it is just this terminal's run.
//
// A packet scanned before a party is chosen is turned away here, without a call, and the main
// process refuses it again if it ever arrives without one. The scan box itself stays live, so a
// machine program sheet scanned into it still reaches the program lookup above.
//
// Finished cartons leave the store on Store Move Out; a carton scanned here is turned away.

const RECENT_LIMIT = 12;

const IDLE: ScanStationFeedback = {
  tone: "idle",
  title: copy.store.readyToScan,
  message: "Scan a packet leaving the store",
  result: null,
  seq: 0,
};

/** "1 BAG (25 KILOGRAM)", or nothing when the packing is unknown. */
const packingLabel = (quantity?: number, unitCode?: string | null, packName?: string | null): string =>
  quantity == null ? "" : `1 ${(packName ?? "").trim() || "PACK"} (${quantity} ${unitCode ?? ""})`.trim();

/** Where a packet went: the party chosen on Scan Out, else its material's section. */
const destinationOf = (result: RawMaterialIssueResult): string | null =>
  result.issuedToPartyName || result.sectionName || null;

/** Shown when a packet is scanned before a party is chosen. Nothing was sent or moved. */
const choosePartyFirst = (seq: number): ScanStationFeedback => ({
  tone: "warn",
  title: copy.moveOut.scanPartyFirstTitle,
  message: copy.moveOut.scanPartyFirstBody,
  result: null,
  seq,
});

/** Who each kind of session is opened for, and what its picker and lists say (Return Move Out, owner 22 Dec 2026). */
const back = copy.supplierReturn;
const KIND_WORDS = {
  ISSUE: {
    step: copy.moveOut.scanPartyStep, select: copy.store.selectParty, choose: copy.moveOut.chooseScanParty, none: copy.moveOut.noScanParties,
    noMatch: copy.moveOut.noScanPartyMatch, help: copy.moveOut.scanPartyHelp, locked: copy.moveOut.scanPartyLocked, toLabel: copy.store.movingOutTo,
    scanToBegin: copy.store.scanToBeginIssuing, recent: copy.store.recentlyIssued, nothingYet: copy.store.nothingIssuedYet,
  },
  SUPPLIER_RETURN: {
    step: back.supplier, select: back.selectSupplier, choose: back.selectSupplier, none: back.noSuppliers,
    noMatch: back.noSupplierMatch, help: back.partyHelp, locked: back.partyLocked, toLabel: back.returningTo,
    scanToBegin: back.scanToBegin, recent: back.recentlyReturned, nothingYet: back.nothingReturnedYet,
  },
} as const satisfies Record<IssueSessionKind, Record<string, string>>;

/** A packet sent back to its supplier reads as a return, never an issue: there is no section and no program. */
const supplierReturnFeedback = (result: RawMaterialIssueResult, packing: string, base: Omit<ScanStationFeedback, "tone" | "title" | "message">): ScanStationFeedback | null => {
  const to = result.issuedToPartyName ?? "";
  const shown = base.result ? { ...base.result, toStatus: back.toStatus(to), facts: (base.result.facts ?? []).filter((fact) => fact.label !== "Goes to") } : null;
  if (result.outcome === "ISSUED") return { ...base, result: shown, tone: "success", title: back.returned, message: back.returnedMessage(packing, to) };
  if (result.outcome === "WRONG_SUPPLIER") return { ...base, result: shown, tone: "error", title: back.wrongSupplier, message: result.reason ?? "" };
  return null;
};

/** Turns the business layer's answer into what the operator reads. Text always, never colour alone. */
const feedbackFor = (result: RawMaterialIssueResult, seq: number, kind: IssueSessionKind = ISSUE_SESSION_KIND.ISSUE): ScanStationFeedback => {
  const packing = packingLabel(result.packingQuantity, result.packingUnitCode, result.packName);
  const base = {
    seq,
    result: {
      qrId: result.qrId,
      product: result.itemDisplayName,
      fromStatus: "In Store",
      toStatus: destinationOf(result) ? `Issued to ${destinationOf(result)}` : "Issued",
      currentStatusLabel:
        result.currentStatus === "IN_STORE" ? "In Store" : result.currentStatus === "ISSUED" ? "Issued" : (result.currentStatus ?? null),
      facts: [
        { label: "Raw material", value: result.itemDisplayName },
        { label: "One pack", value: packing },
        { label: copy.moveOut.movedOutTo, value: result.issuedToPartyName },
        { label: "Goes to", value: result.sectionName },
        // Shown only when a machine program was waiting for this bag. The storekeeper chose no
        // program: the packet's own material and supplier found it (see IssueRawMaterialScanUseCase).
        ...(result.machineProgram
          ? [
              {
                label: "Machine program",
                value: `${result.machineProgram.machineName} — ${result.machineProgram.contractorName}`,
              },
            ]
          : []),
      ],
      at: result.issuedAt,
      atLabel: "Issued",
    },
  };

  const returned = kind === ISSUE_SESSION_KIND.SUPPLIER_RETURN ? supplierReturnFeedback(result, packing, base) : null;
  if (returned) return returned;
  switch (result.outcome) {
    case "ISSUED": {
      const program = result.machineProgram;
      return {
        ...base,
        tone: "success",
        title: "✓ ISSUED",
        // When a machine program was waiting, the count it is now on is the useful sentence —
        // the storekeeper can see how much of the program is still to come.
        message: program
          ? `${packing || "Pack"} → ${program.machineName} · ${program.lineConsumed} of ${program.lineQuantity}${program.unitCode ? ` ${program.unitCode}` : ""} taken` +
            (program.programCompleted ? " · program finished" : "")
          : `${packing || "Pack"} sent to ${destinationOf(result) ?? "its section"}`,
      };
    }
    case "NO_PARTY":
      return { ...base, tone: "warn", title: copy.moveOut.scanPartyRefusedTitle, message: result.reason ?? copy.moveOut.scanPartyFirstBody };
    case "NOT_IN_STORE":
      return { ...base, tone: "error", title: "✕ NOT IN STORE", message: result.reason ?? "This packet is not in the store." };
    case "UNKNOWN_QR":
      return { ...base, tone: "error", title: "✕ NOT REGISTERED", message: "This QR has not been generated in the system." };
    case "NOT_CONFIGURED":
      return { ...base, tone: "error", title: "✕ NOT SET UP", message: result.reason ?? "Set this material's packing and destination first." };
    case "INVALID_FORMAT":
      return { ...base, tone: "error", title: "✕ NOT A RAW MATERIAL QR", message: result.reason ?? "This is not a raw material label." };
    case "NOT_AUTHORIZED":
      return { ...base, tone: "error", title: "✕ NOT AUTHORISED", message: result.reason ?? "Your account cannot issue raw material." };
    case "NOT_ELIGIBLE":
      return { ...base, tone: "error", title: "✕ CANNOT ISSUE", message: result.reason ?? "This packet cannot be issued." };
    case "STATUS_CHANGED":
      return { ...base, tone: "warn", title: "⚠ TRY AGAIN", message: result.reason ?? "Another terminal moved this packet." };
    default:
      return { ...base, tone: "error", title: "✕ NOT ISSUED", message: result.reason ?? "The scan could not be saved." };
  }
};

/** What the scan box says while it is waiting: the next step of choose party, New session, scan. */
function scanHintFor(partyId: string, session: RawMaterialIssueSession | null): string {
  if (!partyId) return copy.moveOut.scanStartHint;
  if (session?.status === "CLOSED") return copy.moveOut.scanSessionClosed;
  return copy.moveOut.scanPressNew;
}

/** "SHAN · started 1 Nov 2026 · 9:00 AM · store", or the first step while there is no session. */
function sessionMetaLine(session: RawMaterialIssueSession | null, partyName: string | null): string {
  if (!session) return copy.moveOut.scanStartHint;
  const party = partyName ? `${partyName} · ` : "";
  const by = session.startedBy ? ` · ${session.startedBy}` : "";
  return `${party}started ${formatDateTime(session.startedAt)}${by}`;
}

/** The party picker's placeholder: none to choose from, or what to do on the Store page or the full screen. */
function pickerPlaceholder(partyCount: number, embedded: boolean, kind: IssueSessionKind): string {
  const words = KIND_WORDS[kind];
  if (partyCount === 0) return words.none;
  return embedded ? words.select : words.choose;
}

/** The full-screen station's scanner pill. */
function scannerPillFor(connected: boolean): { text: string; color: string } {
  return connected ? { text: "Scanner ready", color: "#16a34a" } : { text: "Keyboard input", color: "#94a3b8" };
}

interface RawMaterialOutputPageProps {
  /** Session token; the main process authorises every issue call with it. */
  token: string;
  username?: string;
  /** Returns to where the station was opened from. Hidden when not provided. */
  onBack?: () => void;
  onNavigate?: (route: AppRoute) => void;
  /** Set when the station is a pane of the Store Out page rather than the whole screen. */
  embedded?: boolean;
  /**
   * Reports this terminal's open issue session as it opens or closes, so Store Out can put a
   * Machine Program batch on the same session — and therefore the same printed issue slip — as
   * everything else that left the store here.
   */
  onSessionChange?: (sessionId: string | null) => void;
  /**
   * Handed a MACHINE PROGRAM code scanned into this station's box — MP-000012.
   *
   * This station keeps the keyboard focus whenever its session is open, so the program sheet's
   * QR lands here however carefully the page above arms its own lookup. Rather than refusing it
   * as "not a raw material QR", the station passes it up to whoever owns the program lookup.
   * Only the unmistakable MP form is passed on; a bare number is a mis-scan, not a program.
   */
  onMachineProgramScan?: (code: string) => void;
  /**
   * False while this panel's mode is not the one on the Store page (or a machine program has the
   * page): it then never takes the scanner's focus, so a scan can only land in the mode on screen.
   */
  active?: boolean;
  /** Where this panel's session stands, for the Store page's mode switch. */
  onStatus?: (status: StationStatus) => void;
  /**
   * Given where the screen around the station shows Print slip (the Store page's rail head): the
   * station hands it the print action while there is a slip to print, and leaves its own button out.
   */
  onPrintSlip?: (print: (() => Promise<boolean>) | null) => void;
  /** Move Out to a contractor (the default), or Return Move Out to a supplier (owner, 22 Dec 2026): the same station. */
  kind?: IssueSessionKind;
}

const RawMaterialOutputStation: React.FC<RawMaterialOutputPageProps> = ({
  token,
  username,
  onBack,
  onNavigate,
  embedded = false,
  onSessionChange,
  onMachineProgramScan,
  active = true,
  onStatus,
  onPrintSlip,
  kind = ISSUE_SESSION_KIND.ISSUE,
}) => {
  const words = KIND_WORDS[kind];
  const api = useDesktopApi();
  const { push } = useNotifications();

  const [session, setSession] = useState<RawMaterialIssueSession | null>(null);
  const [summary, setSummary] = useState<RawMaterialIssueSessionSummary | null>(null);
  const [feedback, setFeedback] = useState<ScanStationFeedback>(IDLE);
  const [inputVal, setInputVal] = useState("");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [scannerConnected, setScannerConnected] = useState(false);
  // ONE SESSION, ONE PARTY (0.3.8): choose the party, New session, scan, End session. partyId is
  // the choice; sessionPartyId is the party the open session was started for, and while it is set
  // the choice is locked. The main process holds the same rule on every scan.
  const [parties, setParties] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState("");
  const [sessionPartyId, setSessionPartyId] = useState<string | null>(null);
  const [partiesError, setPartiesError] = useState<string | null>(null);

  const seq = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<string[]>([]);
  const processingRef = useRef(false);
  const focusScanner = useCallback(() => inputRef.current?.focus(), []);
  // Read when a scan finishes: the Store page may have switched mode while it was being saved.
  const activeRef = useRef(active);
  activeRef.current = active;

  const refreshSummary = useCallback(
    async (sessionId: string) => setSummary(await api.getRawMaterialIssueSessionSummary(sessionId)),
    [api]
  );

  // On arrival: today's open session, if this terminal has one, never a new one. A session with
  // packets in it is locked to their party again, so a restart mid-session picks up where it was.
  const loadOpenSession = useCallback(async () => {
    setSessionError(null);
    try {
      const open = await api.getOpenRawMaterialIssueSession(kind);
      setSession(open);
      if (!open) return;
      const current = await api.getRawMaterialIssueSessionSummary(open.id);
      setSummary(current);
      if (current?.partyId) {
        setPartyId(current.partyId);
        setSessionPartyId(current.partyId);
      }
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : copy.states.loadFailedBody);
    }
  }, [api, kind]);

  useEffect(() => {
    void loadOpenSession();
  }, [loadOpenSession]);

  // New session, for the chosen party. Any session still open on this terminal is closed first by
  // the main process, so one terminal has one session at a time.
  const startSession = useCallback(async () => {
    if (!partyId) {
      push("error", copy.store.chooseParty, copy.store.chooseMoveOutParty);
      return;
    }
    setSessionError(null);
    try {
      const result = await api.startRawMaterialIssueSession({ token, startNew: true, kind });
      if (!result.accepted || !result.session) {
        setSessionError(result.reason ?? "The session could not be started.");
        return;
      }
      setSession(result.session);
      setSessionPartyId(partyId);
      setFeedback(IDLE);
      await refreshSummary(result.session.id);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : copy.states.loadFailedBody);
    }
  }, [api, kind, partyId, push, refreshSummary, token]);

  // Only active suppliers and contractors may receive packets — the same domain rule the main
  // process enforces, so the list cannot offer a party the scan would be refused for.
  const loadParties = useCallback(async () => {
    setPartiesError(null);
    try {
      const result = await api.listParties({ pageSize: 1000 });
      const fits: readonly string[] = issueSessionPartyTypes(kind);
      setParties(result.rows.filter((party) => party.status === "ACTIVE" && fits.includes(party.partyType)));
    } catch (error) {
      setPartiesError(error instanceof Error ? error.message : copy.states.loadFailedBody);
    }
  }, [api, kind]);

  useEffect(() => {
    void loadParties();
  }, [loadParties]);

  const partyOptions = useMemo(
    () => parties.map(partyOption),
    [parties]
  );
  const chosenParty = parties.find((party) => party.id === partyId);

  // The session is a database row, not this component's state, so the page above is told
  // which one is open rather than being handed a copy of it.
  useEffect(() => {
    onSessionChange?.(session?.status === "OPEN" ? session.id : null);
  }, [onSessionChange, session]);

  useEffect(() => {
    if (typeof api.getScannerStatus !== "function") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const connected = await api.getScannerStatus();
        if (!cancelled) setScannerConnected(Boolean(connected));
      } catch {
        if (!cancelled) setScannerConnected(false);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [api]);

  // Scanning only in a session started for a party.
  const locked = session?.status === "OPEN" && sessionPartyId !== null;
  const scannerReady = locked;

  // The scanner types into whichever field has focus, so the scan box keeps it.
  useEffect(() => {
    if (scannerReady && active) focusScanner();
  }, [scannerReady, active, feedback.seq, focusScanner]);

  // The Store page's mode switch shows this panel's session state, even while it is hidden.
  useEffect(() => {
    onStatus?.({ sessionId: session?.status === "OPEN" ? (session?.id ?? null) : null, open: session?.status === "OPEN", packets: summary?.totalPackets ?? 0, quantity: quantityFigure(summary?.byMaterial ?? []) });
  }, [onStatus, session, summary]);


  const runScan = useCallback(
    async (code: string) => {
      if (!session || session.status !== "OPEN") return;
      seq.current += 1;
      // No party, no move: turned away here without a call. The main process refuses it too.
      if (!sessionPartyId) {
        setFeedback(choosePartyFirst(seq.current));
        playScanSound("error");
        return;
      }
      const result = await api.rawMaterialIssueScan(code, { token, sessionId: session.id, issuedToPartyId: sessionPartyId });
      setFeedback(feedbackFor(result, seq.current, kind));
      playScanSound(result.accepted ? "success" : "error");
      if (result.accepted) await refreshSummary(session.id);
    },
    [api, refreshSummary, session, sessionPartyId, token]
  );

  // Scans are serialised: a wedge scanner can fire the next code before the last one has
  // been saved, and two overlapping calls would race on the same session.
  const drainQueue = useCallback(async () => {
    if (processingRef.current) return;
    processingRef.current = true;
    try {
      while (queueRef.current.length > 0) {
        await runScan(queueRef.current.shift()!);
      }
    } finally {
      processingRef.current = false;
      if (activeRef.current) focusScanner();
    }
  }, [runScan, focusScanner]);

  const submitScan = useCallback(
    (raw: string) => {
      const cleaned = sanitizeScanInput(raw);
      if (!cleaned || cleaned.length < 3) return;
      setInputVal("");
      // A machine program sheet scanned into the station belongs to the program lookup above it,
      // not to this station. Passed up rather than refused as "not a raw material QR".
      if (onMachineProgramScan && isMachineProgramCodeScan(cleaned)) {
        onMachineProgramScan(cleaned);
        return;
      }
      queueRef.current.push(cleaned);
      void drainQueue();
    },
    [drainQueue, onMachineProgramScan]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submitScan(inputVal);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setInputVal("");
    }
  };

  // Hardware scanners type the whole code in one burst and many are not configured to send
  // a suffix key, so the station submits as soon as the buffer looks complete.
  useEffect(() => {
    if (!inputVal) return;
    const cleaned = sanitizeScanInput(inputVal);
    if (!cleaned) return;
    if (isValidRawMaterialQrId(cleaned) || isCompleteQr(cleaned)) {
      const t = setTimeout(() => submitScan(cleaned), 40);
      return () => clearTimeout(t);
    }
    if (cleaned.length >= 5) {
      const t = setTimeout(() => submitScan(cleaned), 120);
      return () => clearTimeout(t);
    }
  }, [inputVal, submitScan]);

  const endSession = async () => {
    if (!session) return;
    const closed = await api.closeRawMaterialIssueSession(session.id);
    setSession(closed);
    // The party is free again: the next session can be for anyone.
    setSessionPartyId(null);
    await refreshSummary(session.id);
    push("success", "Session closed", `${summary?.totalPackets ?? 0} packet(s) issued`);
  };

  /** Prints the slip; true once it reached the slip printer (the Print button's three states wait on it). */
  const print = useCallback(
    () => printAndAnnounce(async () => (summary ? printIssueSlip(summary, username) : null), push),
    [summary, username, push]
  );

  // The full-screen station prints a slip once there is a packet on it. On the Store page, Print
  // Receipt is in the rail's head as on Move in: from the moment a session opens, and after it ends
  // while it still has packets to print.
  const hasSlip = Boolean(summary && summary.totalPackets > 0);
  const canPrintFromHead = Boolean(summary && (hasSlip || session?.status === "OPEN"));
  useEffect(() => {
    if (!onPrintSlip) return undefined;
    onPrintSlip(canPrintFromHead ? print : null);
    return () => onPrintSlip(null);
  }, [onPrintSlip, canPrintFromHead, print]);

  const scanRows: StationScanRow[] = (summary?.scans ?? [])
    .slice(-RECENT_LIMIT)
    .reverse()
    .map((scan) => materialScanRow(scan, scan.issuedAt, scan.sectionName ?? "Issued"));

  const blocked = Boolean(sessionError);
  const scanHint = scanHintFor(partyId, session);
  // On the Store page there is no room for empty cards: the session and its packets appear once
  // there is a session to show. The full-screen station keeps its fixed layout.
  const showSessionDetails = !embedded || session !== null;
  const sessionParty = parties.find((party) => party.id === sessionPartyId);
  const sessionMeta = sessionMetaLine(session, summary?.partyName ?? null);

  const partyPicker = (
    <SearchableCombobox
      value={partyId}
      icon={<PersonIcon />}
      searchPlaceholder={copy.store.searchParty}
      options={partyOptions}
      placeholder={pickerPlaceholder(partyOptions.length, embedded, kind)}
      emptyLabel={words.noMatch}
      ariaLabel={words.step}
      onChange={(next) => {
        setPartyId(next);
        setFeedback(IDLE);
        // Hand the keyboard straight back to the scanner once the party is chosen.
        setTimeout(focusScanner, 0);
      }}
    />
  );

  return (
    <div
      className={`ssn${embedded ? " ssn--embedded" : ""}`}
      onClick={(e) => {
        // Clicking empty space is never an action; it just hands focus back to the scanner.
        const target = e.target as HTMLElement | null;
        if (target && !target.closest("button, a, input, select, textarea, [role='dialog'], tr.ssn-recent-row")) {
          focusScanner();
        }
      }}
    >
      <style>{SCAN_STATION_CSS}</style>

      {/* Embedded on the Store page the rail above already names the station. */}
      <StationToolbar
        eyebrow={embedded ? undefined : copy.storePage.stationEyebrow}
        title={embedded ? undefined : "Raw Material Output"}
        onBack={onBack}
        // On the Store page the rail's head says Ready / Not Ready, and the session's buttons are in
        // the scan panel and the head, so the toolbar is left empty (and then not shown).
        scannerPill={embedded ? undefined : scannerPillFor(scannerConnected)}
      >
        {embedded ? null : (
          <>
            <button type="button" className="ssn-btn" onClick={() => void startSession()} disabled={locked || !partyId}>
              <PlusIcon />
              New session
            </button>
            <button type="button" className="ssn-btn" onClick={() => void endSession()} disabled={!locked}>
              End session
            </button>
            <StorePrintButton className="ssn-btn" onPrint={print} disabled={!hasSlip} label="Print slip" />
          </>
        )}
        {onNavigate ? (
          <button
            type="button"
            className="ssn-btn ssn-btn--ghost"
            onClick={() => onNavigate("raw-material")}
            title="Set where each material goes when it leaves the store"
          >
            Raw Material
          </button>
        ) : null}
      </StationToolbar>

      {/* On the Store page the party is picked as on Move in, and once the session is open it is
          shown at the top of the scan panel instead. */}
      {!blocked && embedded ? (
        partiesError ? (
          <StateView kind="error" compact message={partiesError} onRetry={() => void loadParties()} />
        ) : locked ? null : (
          <div className="ssn-party-row">
            <div className="ssn-supplier-pick">{partyPicker}</div>
            <PartyTypeBadge partyType={chosenParty?.partyType} />
          </div>
        )
      ) : null}

      {!blocked && !embedded && (
        <section className="qr-step">
          <StepHeading index={1} done={Boolean(partyId)} title={words.step} />
          <div className="qr-step-body">
            {partiesError ? (
              <StateView kind="error" compact message={partiesError} onRetry={() => void loadParties()} />
            ) : locked ? (
              <LockedParty
                name={parties.find((party) => party.id === sessionPartyId)?.partyName}
                partyType={parties.find((party) => party.id === sessionPartyId)?.partyType}
                note={words.locked}
              />
            ) : (
              <>
                {partyPicker}
                <PartyTypeBadge partyType={chosenParty?.partyType} />
                <p className="field-help">{words.help}</p>
              </>
            )}
          </div>
        </section>
      )}

      <div className="ssn-workspace">
        {blocked ? (
          <StationBlocked
            title="Raw Material Output is not available"
            message={sessionError ?? ""}
            onRetry={() => void loadOpenSession()}
          />
        ) : (
          <>
            <ScanPanel
              feedback={locked || !embedded ? feedback : { ...IDLE, message: words.scanToBegin }}
              header={
                embedded && locked ? (
                  <ScanPartyHeader
                    eyebrow={words.toLabel}
                    name={sessionParty?.partyName ?? summary?.partyName ?? "—"}
                    partyType={sessionParty?.partyType}
                  />
                ) : undefined
              }
              action={
                embedded ? <ScanSessionButton open={locked} onStart={() => void startSession()} onEnd={() => void endSession()} /> : undefined
              }
              // The rail leaves the box out until it could take a scan; the full screen keeps its layout.
              showDock={locked || !embedded}
              inputRef={inputRef}
              inputVal={inputVal}
              onInputChange={setInputVal}
              onKeyDown={handleKeyDown}
              onFocusScanner={focusScanner}
              disabled={!scannerReady}
              disabledHint={scanHint}
            />
            {showSessionDetails && embedded ? (
              <aside className="ssn-side">
                {/* Grouped by category, as on Move in. */}
                <SessionGroupsCard
                  title={copy.store.thisSession}
                  code={session?.code ?? null}
                  meta={sessionMeta}
                  groups={sessionGroups(summary?.byMaterial ?? [], copy.store.noCategory)}
                  total={summary?.totalPackets ?? 0}
                  // Per unit, as the printed slip totals it, so the two can never disagree.
                  totalAmount={quantityTotalLine(summary?.byMaterial ?? [])}
                  countLabel={copy.storeStation.packets}
                  totalLabel={copy.columns.total}
                  emptyLabel={words.nothingYet}
                />
              </aside>
            ) : null}
            {embedded ? null : (
            <aside className="ssn-side">
              <SessionCard
                code={session?.code ?? null}
                meta={
                  session
                    ? `Started ${formatDateTime(session.startedAt)}${session.startedBy ? ` · ${session.startedBy}` : ""}`
                    : copy.moveOut.scanStartHint
                }
                tallies={(summary?.bySection ?? []).map((section) => ({
                  key: section.sectionName,
                  label: section.sectionName,
                  count: section.packets,
                }))}
                total={summary?.totalPackets ?? 0}
                totalNoun="packets"
                totalLabel="Issued"
                groupNoun="Destinations"
                subhead="By destination"
                emptyLabel="Nothing issued yet."
              />
              <LastScanCard title="Last issued" row={scanRows[0] ?? null} />
            </aside>
            )}
          </>
        )}
      </div>

      {/* The Store page's rail lists them line by line, as on Move in; the full-screen station keeps its table. */}
      {!blocked && embedded && showSessionDetails ? (
        <RecentScansList
          title={words.recent}
          note={copy.store.lastInSession(RECENT_LIMIT)}
          emptyLabel={words.nothingYet}
          rows={scanRows}
        />
      ) : null}
      {!blocked && !embedded && (
        <RecentScansCard
          title="Recently issued"
          note={`Last ${RECENT_LIMIT} in this session`}
          emptyLabel="No packets issued in this session yet."
          rows={scanRows}
        />
      )}
    </div>
  );
};

/**
 * Raw Material Output: the station where this computer writes the raw material store, and a packet lookup
 * where another computer does (docs/37 section W). The station itself is unchanged.
 */
export const RawMaterialOutputPage: React.FC<RawMaterialOutputPageProps> = (props) => (
  <LeasedStation
    domain={LEASE_DOMAIN.RAW_MATERIAL_STORE}
    reader={(status) => (
      <ReaderStation
        status={status}
        embedded={props.embedded}
        onBack={props.onBack}
        eyebrow={props.embedded ? undefined : copy.storePage.stationEyebrow}
        title={props.embedded ? undefined : "Raw Material Output"}
      />
    )}
  >
    <RawMaterialOutputStation {...props} />
  </LeasedStation>
);
