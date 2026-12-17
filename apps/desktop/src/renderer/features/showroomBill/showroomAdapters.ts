import { cartonsToDozens, fromPaisa, toPaisa } from "@erp/domain";
import { copy } from "../../config/copy";
import type { Gatepass, GatepassStatus, ShowroomBillLineDraft } from "../../types/desktopApi";
import { withFigures, type BillLine } from "../billing/billLines";
import type { PartyFacts } from "../parties/PartyCard";
import type { ShowroomBill, ShowroomGatepass } from "./showroomBillReply";

// The showroom's documents in the factory screens' shapes (owner, 17 Dec 2026: "same as factory, for showroom"), so
// the factory's own Gatepass and Sale Voucher components show them (R1): the walk-in customer in the party's place,
// no transport, every carton issued directly (the showroom has no QR), one version. Nothing here is a business rule:
// the figures are the main process's, and the bill's lines go back to it in paisa to be checked again.

const FACTORY_STATUS: Record<ShowroomGatepass["status"], GatepassStatus> = { OPEN: "CREATED", BILLED: "BILLED", CANCELLED: "CANCELLED" };

/** The customer as the party card shows them: the name (or Walk-in customer), the phone where a city would be. */
export const customerFacts = (customer: { customerName: string | null; customerPhone: string | null }): PartyFacts => ({
  partyName: customer.customerName ?? copy.showroomBill.walkIn,
  partyCode: "",
  city: customer.customerPhone,
});

/** A showroom gatepass as the factory's Gatepass components read one. */
export const toFactoryGatepass = (gatepass: ShowroomGatepass): Gatepass => ({
  id: gatepass.id,
  code: gatepass.code,
  gatepassNumber: gatepass.gatepassNumber,
  partyId: "",
  partyName: gatepass.customerName ?? copy.showroomBill.walkIn,
  partyCode: "",
  partyCity: gatepass.customerPhone,
  gatepassDate: gatepass.businessDate,
  status: FACTORY_STATUS[gatepass.status],
  biltyNumber: null,
  transportVia: null,
  remarks: gatepass.remarks,
  totalQuantity: gatepass.totalCartons,
  dispatchedFromStoreQuantity: 0,
  issuedDirectlyQuantity: gatepass.status === "CANCELLED" ? 0 : gatepass.totalCartons,
  outstandingQuantity: 0,
  lineCount: gatepass.lines.length,
  createdBy: gatepass.createdBy,
  createdAt: gatepass.createdAt,
  updatedAt: gatepass.cancelledAt ?? gatepass.createdAt,
  cancelledAt: gatepass.cancelledAt,
  cancelledBy: gatepass.cancelledBy,
  cancelReason: gatepass.cancelReason,
  revisionNo: 1,
  editedAt: null,
  editedBy: null,
  deletedAt: null,
  deletedBy: null,
  deleteReason: null,
  versions: [],
  lines: gatepass.lines.map((line) => ({
    id: line.id,
    lineNo: line.lineNo,
    productVariantId: line.productVariantId,
    article: line.article,
    color: line.color,
    size: line.size,
    groupName: line.groupName,
    quantity: line.cartons,
    storeQuantityAtCreation: line.storeQuantityAtCreation,
    dispatchedFromStoreQuantity: 0,
    issuedDirectlyQuantity: line.cartons,
    outstandingQuantity: 0,
  })),
});

/** A saved bill's lines as the factory bill table shows them, in rupees and dozens. */
export const billLinesOf = (bill: ShowroomBill): BillLine[] =>
  bill.lines.map((line) =>
    withFigures({
      id: line.id,
      productVariantId: line.productVariantId,
      article: line.article,
      size: line.size,
      priceType: line.priceType,
      normalRate: null,
      dznQty: cartonsToDozens(line.cartons),
      pairRate: fromPaisa(line.pairRatePaisa),
      pairDisc: fromPaisa(line.lessPerPairPaisa),
      discSource: "",
    })
  );

/** The bill on screen as the main process takes it: cartons, and rate and less per pair in paisa. */
export const billLineDrafts = (lines: readonly BillLine[]): ShowroomBillLineDraft[] =>
  lines.map((line) => ({
    productVariantId: line.productVariantId,
    priceType: line.priceType,
    cartons: line.unitQty,
    pairRatePaisa: toPaisa(line.pairRate),
    lessPerPairPaisa: toPaisa(line.pairDisc),
  }));
