import { cartonsToDozens, fromPaisa, toPaisa } from "@erp/domain";
import { copy } from "../../config/copy";
import type { ShowroomBillEdit, ShowroomBillLineDraft, ShowroomBillToSave, ShowroomPaymentDraft } from "../../types/desktopApi";
import { withFigures, type BillLine } from "../billing/billLines";
import type { DraftArticle, GatepassDraft } from "../gatepass/gatepassDraft";
import type { PartyFacts } from "../parties/PartyCard";
import type { CustomerFields } from "./CustomerSection";
import type { ShowroomBill } from "./showroomBillReply";

// The showroom's cash bill in the factory screens' shapes, so the factory's own bill parts show it (R1): the walk-in
// customer in the party's place. Nothing here is a business rule: the figures are the main process's, and the bill goes
// back to it in paisa to be checked again.

/** The customer as the party card shows them: the name (or Walk-in customer), the phone where a city would be. */
export const customerFacts = (customer: { customerName: string | null; customerPhone: string | null }): PartyFacts => ({
  partyName: customer.customerName?.trim() ? customer.customerName : copy.showroomBill.walkIn,
  partyCode: "",
  city: customer.customerPhone?.trim() ? customer.customerPhone : null,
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

/** The bill on screen as the main process takes it: the colours picked in cartons, each line's rate and less in paisa. */
export const cashBillToSave = (input: {
  businessDate: string;
  bookNo: string;
  remarks: string;
  customer: CustomerFields;
  billLess: number;
  draft: GatepassDraft;
  lines: readonly BillLine[];
  payments: ShowroomPaymentDraft[];
}): Omit<ShowroomBillToSave, "requestId"> => ({
  businessDate: input.businessDate,
  // A ledger party's bill names the party: its name and phone are the main process's to fill.
  ...(input.customer.partyId ? { partyId: input.customer.partyId } : {}),
  customerName: input.customer.partyId ? "" : input.customer.customerName.trim(),
  customerPhone: input.customer.customerPhone.trim(),
  bookNo: input.bookNo.trim(),
  remarks: input.remarks.trim(),
  billLessPerPairPaisa: toPaisa(input.billLess),
  items: input.draft.lines.filter((line) => line.quantity > 0).map((line) => ({ productVariantId: line.productVariantId, cartons: line.quantity })),
  lines: lineDrafts(input.lines),
  payments: input.payments,
});

/** Each line's price as the main process takes it: rate and less per pair in paisa. */
const lineDrafts = (lines: readonly BillLine[]): ShowroomBillLineDraft[] =>
  lines.map((line) => ({ article: line.article, size: line.size, priceType: line.priceType, pairRatePaisa: toPaisa(line.pairRate), lessPerPairPaisa: toPaisa(line.pairDisc) }));

/** A saved bill priced again: its lines, its less and who it is for. Its cartons are the main process's own. */
export const cashBillEdit = (input: { billId: string; bookNo: string; remarks: string; customer: CustomerFields; billLess: number; lines: readonly BillLine[] }): ShowroomBillEdit => ({
  billId: input.billId,
  customerName: input.customer.customerName.trim(),
  customerPhone: input.customer.customerPhone.trim(),
  bookNo: input.bookNo.trim(),
  remarks: input.remarks.trim(),
  billLessPerPairPaisa: toPaisa(input.billLess),
  lines: lineDrafts(input.lines),
});

/** Colours asked for beyond what the showroom holds, as "SK6 7/10 BLACK": the main process refuses them too. */
export const shortColours = (articles: readonly DraftArticle[]): string[] =>
  articles.flatMap((entry) =>
    entry.colours
      .filter((colour) => (colour.check.value ?? 0) > colour.currentStock)
      .map((colour) => `${entry.article} ${entry.size} ${colour.colour}`)
  );
