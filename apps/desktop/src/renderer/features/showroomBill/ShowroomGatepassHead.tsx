import React from "react";
import { copy } from "../../config/copy";
import { formatGatepassDate, formatGatepassDateTime } from "../../utils/gatepassPrint";
import { PartyCard } from "../parties/PartyCard";
import { dozensText } from "../gatepass/gatepassDraft";
import { customerFacts } from "./showroomAdapters";
import type { ShowroomGatepass } from "./showroomBillReply";

// The top of a stored showroom gatepass, in the factory head's place and look (GatepassDocumentHead.tsx): the
// customer, the date, who made it, its bill, and, when it was cancelled, who did it, when and why.

const NO_BALANCE = { status: "hidden" } as const;

const factsOf = (gatepass: ShowroomGatepass): Array<[string, string]> => {
  const facts: Array<[string, string]> = [
    [copy.columns.date, formatGatepassDate(gatepass.businessDate)],
    [copy.gatepass.preparedBy, gatepass.createdBy],
    [copy.gatepass.totalCartons, dozensText(gatepass.totalCartons)],
    [copy.showroomBill.billColumn, gatepass.billCode ?? copy.showroomBill.notBilled],
  ];
  if (gatepass.remarks) facts.push([copy.columns.remarks, gatepass.remarks]);
  return facts;
};

export const ShowroomGatepassHead: React.FC<{ gatepass: ShowroomGatepass }> = ({ gatepass }) => (
  <section className="card gp-card gp-section" data-testid="showroom-gatepass-head">
    {gatepass.status === "CANCELLED" && (
      <div className="gp-alert gp-alert--warn" role="status">
        <strong>{copy.gatepass.cancelled}</strong> {formatGatepassDateTime(gatepass.cancelledAt)} {copy.gatepass.by} {gatepass.cancelledBy ?? copy.common.none}
        {gatepass.cancelReason ? ` — ${gatepass.cancelReason}` : ""}. {copy.showroomBill.cancelledNote}
      </div>
    )}
    <PartyCard party={customerFacts(gatepass)} balance={NO_BALANCE} />
    <dl className="gp-doc-facts">
      {factsOf(gatepass).map(([label, value]) => (
        <div key={label}>
          <dt className="card-eyebrow">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  </section>
);
