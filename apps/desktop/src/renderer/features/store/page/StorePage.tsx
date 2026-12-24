import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AppRoute } from "../../../app/routes";
import { copy } from "../../../config/copy";
import { PageHeader } from "../../../components/layout/PageHeader";
import { HOME_ROUTE } from "../../auth/session";
import { SplitHandle, splitWidth, useSplitFraction } from "../../../components/shared/SplitHandle";
import { useRawMaterialLookups } from "../../rawMaterial/useRawMaterialLookups";
import { SCAN_STATION_CSS } from "../../scanStation/scanStation";
import { loadSlipLogoDataUrl } from "../../../platform/print";
import { IssuingWorkArea } from "./IssuingWorkArea";
import { MachineProgramsDialog } from "./MachineProgramsDialog";
import { ModeSwitch } from "./ModeSwitch";
import { ProgramRail, ProgramWork } from "./ProgramSlot";
import { ReceivingWorkArea } from "./ReceivingWorkArea";
import { ReturnWorkArea } from "./ReturnWorkArea";
import { ISSUE_SESSION_KIND, RECEIVING_SESSION_KIND, STORE_DIRECTION } from "@erp/domain";
import { ScanInRail } from "./ScanInRail";
import { ScanOutRail } from "./ScanOutRail";
import type { StoreAccess, StoreMode } from "./storeTabs";
import { useModeKeys } from "./useModeKeys";
import { useStoreProgram } from "./useStoreProgram";
import { NO_SESSION, type StationStatus } from "./stationStatus";

// THE STORE PAGE (0.3.9) — Receiving and Issuing on one page, in place of Store Station, Store In
// and Store Out.
//
//   [777 SEVEN]                    STORE                     [bell] [avatar]
//   [ Receiving · Session open · 12 packets ][ Issuing · Nothing started ]     (keys 1 and 2)
//   ┌ the active mode's work area ─────────────────┬ its scan rail, ~380px ┐
//
// 0.4.1: the Daily report is each mode's last tab, and the Machine programs button is hidden. Its
// dialog stays: showMachinePrograms puts the button back. A program still opens from a scanned
// program sheet on Scan Out, and from a notification.
//
// THE SPLIT between the work area and the scan rail can be dragged (0.4.1). The rail's width is a
// share of the page, clamped so neither side drops below a usable width, so it follows the window;
// each computer remembers its own. On a narrow screen the page stacks and the handle goes.
//
// BOTH STATIONS LIVE HERE, for as long as the page does: each keeps its session whichever mode is on
// screen, and the switch shows both. Both rails stay mounted; the inactive one is hidden and its scan
// box disarmed (the stations' `active`), so a scan can only land in the mode being looked at.
//
// AN OPEN MACHINE PROGRAM takes the work area and the rail (ProgramSlot). Both stations stay mounted
// and disarmed meanwhile: the program's own scanner is the one box listening.

/** The scan rail's share of the page: its limits, and the default the CSS starts from (theme.css). */
const RAIL = { min: 0.2, max: 0.6, default: 0.5, minPx: 300, workMinPx: 420, storageKey: "erp.store.rail-width" } as const;

interface StorePageProps {
  mode: StoreMode;
  token: string;
  username?: string;
  isAdmin: boolean;
  access: StoreAccess;
  onModeChange: (mode: StoreMode) => void;
  onNavigate: (route: AppRoute) => void;
  /** Absent when this account may not open the Carton QR Generator. */
  onOpenCartonQr?: () => void;
  /**
   * The header's right-hand side: the bell and the profile avatar (App builds them, as
   * HeaderActions). The page has no top bar over it, so this is where everyone's bell lives here.
   */
  headerActions?: React.ReactNode;
  /** Shows the Machine programs button (hidden since 0.4.1). */
  showMachinePrograms?: boolean;
  /** A machine program to open on arrival, from a notification or the Machine Program page. */
  initialProgramId?: string;
  onInitialProgramConsumed?: () => void;
}

export const StorePage: React.FC<StorePageProps> = (props) => {
  const { mode, token, username, isAdmin, access, onModeChange, onNavigate } = props;
  // The slip's logo is drawn once and kept (platform/print.ts): drawn as the page opens, the first Print does not wait for
  // it (owner, 24 Dec 2026: "prints are taking too long").
  useEffect(() => { void loadSlipLogoDataUrl(); }, []);
  // Each panel reports where its session stands; the switch shows both, and program batches ride
  // Issuing's open session onto its slip.
  const [receivingStatus, setReceivingStatus] = useState<StationStatus>(NO_SESSION);
  const [issuingStatus, setIssuingStatus] = useState<StationStatus>(NO_SESSION);
  const [returningStatus, setReturningStatus] = useState<StationStatus>(NO_SESSION);
  const [returningOutStatus, setReturningOutStatus] = useState<StationStatus>(NO_SESSION);
  const programs = useStoreProgram({ token, issueSessionId: issuingStatus.sessionId, initialProgramId: props.initialProgramId, onInitialProgramConsumed: props.onInitialProgramConsumed });
  // A panel may take the scanner's focus only while its mode is on screen and nothing else has the
  // page — a machine program, or the pick-list. When that ends, it takes the focus back by itself.
  const free = !programs.isOpen && !programs.dialogOpen;
  const lookups = useRawMaterialLookups();
  useModeKeys(onModeChange);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [railFraction, setRailFraction] = useSplitFraction(RAIL.storageKey, RAIL.min, RAIL.max);
  const bodyStyle =
    railFraction === null ? undefined : ({ ["--sp-rail-width"]: splitWidth(railFraction, RAIL.minPx, RAIL.workMinPx) } as React.CSSProperties);

  // Receipts → Continue opened the full-screen station; here the open session is already on the rail.
  const navigate = useCallback((route: AppRoute) => (route === "raw-material-input" ? onModeChange("receiving") : onNavigate(route)), [onModeChange, onNavigate]);
  const shared = { token, username, isAdmin, access, lookups, onNavigate: navigate };
  const issuingKey = `${issuingStatus.sessionId ?? ""}|${issuingStatus.open}|${issuingStatus.packets}`;
  const showing = (which: StoreMode) => mode === which && !programs.isOpen;

  return (
    <div className="sp-page">
      <style>{SCAN_STATION_CSS}</style>
      {/* The owner's header design (0.4.1): the brand on the left, STORE in the middle, the bell and
          the profile on the right, on the sky that runs down the page. Every other screen now
          wears the same header (PageHeader); this page draws its own so it sits on the sky. */}
      <PageHeader
        title={copy.storePage.title}
        onDashboard={() => onNavigate(HOME_ROUTE)}
        actions={
          <>
            {props.showMachinePrograms ? (
              <button type="button" className="btn btn-secondary" aria-haspopup="dialog" onClick={programs.openDialog}>
                {copy.storePage.machinePrograms}
              </button>
            ) : null}
            {props.headerActions}
          </>
        }
      />

      <ModeSwitch
        mode={mode}
        receiving={receivingStatus}
        issuing={issuingStatus}
        returning={returningStatus}
        returningOut={returningOutStatus}
        onSelect={onModeChange}
      />

      <div className="sp-body" ref={bodyRef} style={bodyStyle}>
        <div hidden={!showing("receiving")} className="sp-work-slot">
          <ReceivingWorkArea {...shared} />
        </div>
        <div hidden={!showing("issuing")} className="sp-work-slot">
          <IssuingWorkArea {...shared} sessionKey={issuingKey} />
        </div>
        <div hidden={!showing("returning")} className="sp-work-slot">
          <ReturnWorkArea {...shared} direction={STORE_DIRECTION.IN} />
        </div>
        <div hidden={!showing("returningOut")} className="sp-work-slot">
          <ReturnWorkArea {...shared} direction={STORE_DIRECTION.OUT} />
        </div>
        {programs.isOpen ? <ProgramWork store={programs} mode={mode} /> : null}
        <SplitHandle
          label={copy.storePage.resizeRail}
          containerRef={bodyRef}
          fraction={railFraction}
          defaultFraction={RAIL.default}
          min={RAIL.min}
          max={RAIL.max}
          onChange={setRailFraction}
          className="sp-split"
        />
        <ScanInRail
          token={token}
          username={username}
          hidden={!showing("receiving")}
          active={mode === "receiving" && free}
          status={receivingStatus}
          onStatus={setReceivingStatus}
        />
        <ScanOutRail
          token={token}
          username={username}
          hidden={!showing("issuing")}
          active={mode === "issuing" && free}
          status={issuingStatus}
          onStatus={setIssuingStatus}
          onMachineProgramScan={programs.openProgram}
        />
        <ScanInRail
          token={token}
          username={username}
          hidden={!showing("returning")}
          active={mode === "returning" && free}
          status={returningStatus}
          onStatus={setReturningStatus}
          kind={RECEIVING_SESSION_KIND.RETURN}
        />
        {/* Return Move Out (owner, 22 Dec 2026): a supplier's own packets going back. No Machine Program opens here. */}
        <ScanOutRail
          token={token}
          username={username}
          hidden={!showing("returningOut")}
          active={mode === "returningOut" && free}
          status={returningOutStatus}
          onStatus={setReturningOutStatus}
          kind={ISSUE_SESSION_KIND.SUPPLIER_RETURN}
        />
        {programs.isOpen ? <ProgramRail store={programs} mode={mode} token={token} /> : null}
      </div>

      {programs.dialogOpen ? (
        <MachineProgramsDialog
          onOpen={programs.openProgram}
          busy={programs.program.loading}
          error={programs.program.error}
          onClose={programs.closeDialog}
          onOpenCartonQr={props.onOpenCartonQr}
        />
      ) : null}
    </div>
  );
};
