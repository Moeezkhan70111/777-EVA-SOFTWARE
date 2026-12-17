import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../config/copy";
import { NotificationsProvider } from "../state/NotificationsContext";
import { ShowroomBillPage } from "./ShowroomBillPage";
import { ShowroomGatepassPage } from "./ShowroomGatepassPage";

// SHOWROOM GATEPASS → BILL as the owner meets it (owner, 17 Dec 2026: "same as factory, for showroom"; docs/65 step
// 4.2): the factory screens with a walk-in customer, the showroom's stock, SHRMGP- and SHRMBILL- numbers. The bill's
// quantities are the gatepass's; the rate and less go back in paisa for the main process to check. Asserted in words.

const text = copy.showroomBill;

const gatepass = (over: Record<string, unknown> = {}) => ({
  id: "g-1", gatepassNumber: 1, code: "SHRMGP-0000001", status: "OPEN", businessDate: "2026-12-17", customerName: "Ali", customerPhone: "0300",
  totalCartons: 6, remarks: null, createdBy: "showroom", createdAt: "2026-12-17T07:00:00.000Z", cancelledBy: null, cancelledAt: null,
  cancelReason: null, billId: null, billCode: null,
  lines: [
    { id: "gl-1", lineNo: 1, productVariantId: "v-red", article: "SK6", size: "7/10", color: "RED", groupName: null, cartons: 4, storeQuantityAtCreation: 10 },
    { id: "gl-2", lineNo: 2, productVariantId: "v-blue", article: "SK6", size: "7/10", color: "BLUE", groupName: null, cartons: 2, storeQuantityAtCreation: 6 },
  ],
  ...over,
});

const bill = (over: Record<string, unknown> = {}) => ({
  id: "b-1", billNumber: 1, code: "SHRMBILL-00001", status: "SAVED", gatepassId: "g-1", gatepassCode: "SHRMGP-0000001", businessDate: "2026-12-17",
  customerName: "Ali", customerPhone: "0300", bookNo: null, totalPairs: 36, grossPaisa: 1_980_000, lessPaisa: 72_000, netPaisa: 1_908_000,
  remarks: null, createdBy: "showroom", createdAt: "2026-12-17T08:00:00.000Z", cancelledBy: null, cancelledAt: null, cancelReason: null,
  lines: [{ id: "bl-1", lineNo: 1, productVariantId: "v-red", article: "SK6", size: "7/10", priceType: "NORMAL", cartons: 6,
    pairRatePaisa: 55_000, lessPerPairPaisa: 2_000, amountPaisa: 1_980_000, netPaisa: 1_908_000 }],
  ...over,
});

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    listShowroomStock: vi.fn().mockResolvedValue({ accepted: true, rows: [] }),
    listShowroomGatepasses: vi.fn().mockResolvedValue({ accepted: true, page: { gatepasses: [gatepass()], total: 1, page: 1, pages: 1 } }),
    listShowroomBills: vi.fn().mockResolvedValue({ accepted: true, page: { bills: [], total: 0, page: 1, pages: 1 } }),
    getShowroomGatepassByNumber: vi.fn().mockResolvedValue({ accepted: true, gatepass: gatepass() }),
    getShowroomGatepass: vi.fn().mockResolvedValue({ accepted: true, gatepass: gatepass() }),
    getShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill() }),
    getShowroomBillByNumber: vi.fn().mockResolvedValue({ accepted: true, bill: bill() }),
    saveShowroomGatepass: vi.fn(),
    saveShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill() }),
    cancelShowroomGatepass: vi.fn(),
    cancelShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill({ status: "CANCELLED", cancelReason: "wrong rate" }) }),
    getSaleableVariant: vi.fn().mockResolvedValue({ id: "v-red", articleSizeId: "as-1", article: "SK6", size: "7/10", color: "RED", sellingPrice: 550, stockQuantity: 0, articleSeriesId: null, productGroupId: null }),
    getProductImage: vi.fn().mockResolvedValue(null),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
});

const showGatepassPage = (onMakeBill = vi.fn()) => {
  render(<NotificationsProvider><ShowroomGatepassPage onMakeBill={onMakeBill} /></NotificationsProvider>);
  return onMakeBill;
};
const showBillPage = (fromGatepassId?: string) =>
  render(<NotificationsProvider><ShowroomBillPage fromGatepassId={fromGatepassId} onLeave={vi.fn()} /></NotificationsProvider>);

describe("Showroom Gatepass", () => {
  it("says the showroom holds nothing yet, and offers no gatepass without articles", async () => {
    showGatepassPage();
    expect(await screen.findByText(text.noStockTitle)).toBeInTheDocument();
    expect(screen.getByTestId("gatepass-create")).toBeDisabled();
  });

  it("opens a gatepass by number with its customer, and Make Bill sends it to the bill", async () => {
    const onMakeBill = showGatepassPage();
    await userEvent.type(await screen.findByTestId("gatepass-number-input"), "1{Enter}");
    expect(await screen.findByText("Showroom Gatepass SHRMGP-0000001")).toBeInTheDocument();
    expect(screen.getAllByText(/Ali/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: copy.gatepass.makeBill }));
    expect(onMakeBill).toHaveBeenCalledWith("g-1");
  });
});

describe("Showroom Bill", () => {
  it("drafts the bill from its gatepass, one line per article and size at the Product List's rate, and saves it in paisa", async () => {
    showBillPage("g-1");
    expect(await screen.findByText(/SK6/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("bill-save")).toBeEnabled());
    await userEvent.click(screen.getByTestId("bill-save"));
    await waitFor(() => expect(api.saveShowroomBill).toHaveBeenCalled());
    expect(api.saveShowroomBill.mock.calls[0][0]).toMatchObject({
      gatepassId: "g-1", businessDate: "2026-12-17",
      lines: [{ productVariantId: "v-red", priceType: "NORMAL", cartons: 6, pairRatePaisa: 55_000, lessPerPairPaisa: 0 }],
    });
    expect(await screen.findByTestId("voucher-number")).toHaveTextContent("SHRMBILL-00001");
  });

  it("opens the bill already made from a billed gatepass instead of a second one", async () => {
    api.getShowroomGatepass.mockResolvedValue({ accepted: true, gatepass: gatepass({ status: "BILLED", billId: "b-1", billCode: "SHRMBILL-00001" }) });
    showBillPage("g-1");
    expect(await screen.findByTestId("voucher-number")).toHaveTextContent("SHRMBILL-00001");
    expect(screen.getByTestId("bill-save")).toBeDisabled();
    expect(api.saveShowroomBill).not.toHaveBeenCalled();
  });

  it("cancels a saved bill with a reason, never deletes it", async () => {
    api.getShowroomGatepass.mockResolvedValue({ accepted: true, gatepass: gatepass({ status: "BILLED", billId: "b-1", billCode: "SHRMBILL-00001" }) });
    showBillPage("g-1");
    await userEvent.click(await screen.findByRole("button", { name: text.cancelBill }));
    await userEvent.type(screen.getByLabelText(text.cancelReasonLabel), "wrong rate");
    await userEvent.click(screen.getByRole("button", { name: text.cancel }));
    await waitFor(() => expect(api.cancelShowroomBill).toHaveBeenCalledWith({ billId: "b-1", reason: "wrong rate" }));
    expect(await screen.findByText(text.cancelledBillNote("SHRMGP-0000001"), { exact: false })).toBeInTheDocument();
  });
});
