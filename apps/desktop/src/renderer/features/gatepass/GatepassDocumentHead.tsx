import React from "react";
import { copy } from "../../config/copy";
import type { Gatepass } from "../../types/desktopApi";
import { formatGatepassDate, formatGatepassDateTime } from "../../utils/gatepassPrint";
import { PartyCard } from "../parties/PartyCard";
import type { PartyBalanceState } from "../parties/usePartyBalance";
import { describeStoreProgress, type CartonFigures } from "./gatepassProgress";
import { dozensText } from "./gatepassDraft";

// The top of a stored Gatepass, read-only: the party (with today's balance), the book's
// header facts, how much of it Store Move Out has taken so far, and — when it was
// cancelled — who did it, when and why.

interface GatepassDocumentHeadProps {
  document: Gatepass;
  balance: PartyBalanceState;
}

type StoreFigures = Pick<Gatepass, "totalQuantity" | "issuedDirectlyQuantity" | "dispatchedFromStoreQuantity" | "outstandingQuantity">;

/** A document's (or list row's) carton figures, in the shape the one wording rule reads. */
export const documentFigures = (document: StoreFigures): CartonFigures => ({
  total: document.totalQuantity,
  issuedDirectly: document.issuedDirectlyQuantity,
  scanned: document.dispatchedFromStoreQuantity,
  remaining: document.outstandingQuantity,
});

/** "2 of 3 moved out" / "All moved out" / "All cartons issued — …" — the store's progress (gatepassProgress.ts). */
export const describeMoveOutProgress = (document: StoreFigures): string => describeStoreProgress(documentFigures(document));

export const GatepassDocumentHead: React.FC<GatepassDocumentHeadProps> = ({ document, balance }) => {
  const facts: Array<[string, string]> = [
    [copy.columns.date, formatGatepassDate(document.gatepassDate)],
    [copy.gatepass.preparedBy, document.createdBy ?? copy.common.none],
    [copy.gatepass.bookNumber, document.bookNumber ?? copy.common.none],
    // No longer asked for (owner, 26 Dec 2026): shown only on a gatepass that has them.
    ...(document.biltyNumber ? [[copy.gatepass.biltyNumber, document.biltyNumber] as [string, string]] : []),
    ...(document.transportVia ? [[copy.gatepass.transportVia, document.transportVia] as [string, string]] : []),
    [copy.gatepass.movedOut, describeMoveOutProgress(document)],
  ];
  // Only a gatepass that issued cartons directly gets the breakdown: a QR-only one reads as it always did.
  if (document.issuedDirectlyQuantity > 0) {
    facts.push(
      [copy.gatepass.totalCartons, dozensText(document.totalQuantity)],
      [copy.gatepass.issuedDirectly, String(document.issuedDirectlyQuantity)],
      [copy.gatepass.scannedOut, String(document.dispatchedFromStoreQuantity)],
      [copy.gatepass.remainingToScan, String(document.outstandingQuantity)]
    );
  }
  if (document.remarks) facts.push([copy.columns.remarks, document.remarks]);

  return (
    <section className="card gp-card gp-section" data-testid="gatepass-document-head">
      {document.status === "CANCELLED" && (
        <div className="gp-alert gp-alert--warn" role="status" data-testid="gatepass-cancelled-banner">
          <strong>{copy.gatepass.cancelled}</strong> {formatGatepassDateTime(document.cancelledAt)} {copy.gatepass.by} {document.cancelledBy ?? copy.common.none}
          {document.cancelReason ? ` — ${document.cancelReason}` : ""}. {copy.gatepass.cancelledNote}
        </div>
      )}
      <PartyCard party={{ partyName: document.partyName, partyCode: document.partyCode, city: document.partyCity }} balance={balance} />
      <dl className="gp-doc-facts" data-testid="gatepass-document-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="card-eyebrow">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};
