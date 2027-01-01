import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../config/copy";
import { NotificationsProvider } from "../state/NotificationsContext";
import { CashCustomerBillingPage } from "./CashCustomerBillingPage";

// CASH CUSTOMER BILLING as the owner meets it (owner, 17 Dec 2026; docs/65 step 4.2): pick cartons by colour, the bill
// shows each size once without colours at the Product List's rate, the less typed once goes on every line and any
// line's less may be changed. The bill goes to the main process in paisa, with its colours. Asserted in words.

const text = copy.showroomBill;
const pay = copy.showroomPayment;

const stockRow = (productVariantId: string, size: string, color: string, storeQuantity: number) => ({
  productVariantId, article: "SK6", size, color, groupName: null, storeQuantity, reservedQuantity: 0, reflectedQuantity: storeQuantity,
});

const RATES: Record<string, number> = { "v-red-710": 550, "v-blue-710": 550, "v-red-46": 500 };

const bill = (over: Record<string, unknown> = {}) => ({
  id: "b-1", billNumber: 1, code: "SHRMBILL-00001", status: "SAVED", businessDate: "2026-12-17", partyId: null, customerName: "Ali", customerPhone: "0300",
  bookNo: null, billLessPerPairPaisa: 2_000, totalCartons: 6, totalPairs: 36, grossPaisa: 1_980_000, lessPaisa: 72_000, netPaisa: 1_908_000,
  remarks: null, createdBy: "showroom", createdAt: "2026-12-17T08:00:00.000Z", cancelledBy: null, cancelledAt: null, cancelReason: null,
  editCount: 0, editedBy: null, editedAt: null, lessPerPairLowPaisa: 2_000, lessPerPairHighPaisa: 2_000,
  paidPaisa: 0, duePaisa: 1_908_000, unconfirmedPaisa: 0, paidState: "UNPAID", paidMethods: [], refundedPaisa: 0, letGoPaisa: 0, payments: [],
  lines: [{ id: "bl-1", lineNo: 1, productVariantId: "v-red-710", article: "SK6", size: "7/10", priceType: "NORMAL", cartons: 6,
    pairRatePaisa: 55_000, lessPerPairPaisa: 2_000, amountPaisa: 1_980_000, netPaisa: 1_908_000 }],
  items: [
    { id: "i-1", lineId: "bl-1", productVariantId: "v-red-710", article: "SK6", size: "7/10", color: "RED", cartons: 4 },
    { id: "i-2", lineId: "bl-1", productVariantId: "v-blue-710", article: "SK6", size: "7/10", color: "BLUE", cartons: 2 },
  ],
  ...over,
});

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    listShowroomStock: vi.fn().mockResolvedValue({ accepted: true, rows: [stockRow("v-red-710", "7/10", "RED", 10), stockRow("v-blue-710", "7/10", "BLUE", 6), stockRow("v-red-46", "4/6", "RED", 4)] }),
    listShowroomBills: vi.fn().mockResolvedValue({ accepted: true, page: { bills: [], total: 0, page: 1, pages: 1 } }),
    getShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill() }),
    getShowroomBillByNumber: vi.fn().mockResolvedValue({ accepted: true, bill: bill() }),
    saveShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill() }),
    editShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill({ billLessPerPairPaisa: 3_000, editCount: 1, editedBy: "showroom", editedAt: "2026-12-17T09:00:00.000Z" }) }),
    cancelShowroomBill: vi.fn().mockResolvedValue({ accepted: true, bill: bill({ status: "CANCELLED", cancelReason: "wrong rate" }) }),
    listShowroomParties: vi.fn().mockResolvedValue({ accepted: true, parties: [{ id: "p-hamza", partyCode: "PTY-000044", partyName: "HAMZA TRADERS", partyNameUrdu: "", city: "Lahore" }] }),
    resolveProductDiscountWithPrice: vi.fn().mockResolvedValue({ discountPerPair: 25, source: "ARTICLE" }),
    getSaleableVariant: vi.fn().mockImplementation(async (id: string) => ({ id, sellingPrice: RATES[id] ?? 0 })),
    getProductImage: vi.fn().mockResolvedValue(null),
    listArticleImages: vi.fn().mockResolvedValue([]),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
});

const showPage = () => render(<NotificationsProvider><CashCustomerBillingPage onLeave={vi.fn()} /></NotificationsProvider>);

const addSk6 = async () => {
  await waitFor(() => expect(screen.getByTestId("gatepass-add-article")).toBeEnabled());
  await act(async () => { fireEvent.click(screen.getByTestId("gatepass-add-article")); });
  const picker = await screen.findByTestId("gatepass-article-picker");
  await act(async () => { fireEvent.change(within(picker).getByLabelText("Search article"), { target: { value: "SK6" } }); });
  const option = within(await within(picker).findByRole("listbox")).getAllByRole("option")[0];
  await act(async () => { fireEvent.mouseDown(option); });
};

const typeIn = async (label: string, value: string) => {
  await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); });
};

const lineFigure = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe("Cash Customer Billing", () => {
  it("shows each size's price in its row as it is picked, at the Product List's rate, and gives the bill's less to every line", async () => {
    showPage();
    await addSk6();
    await typeIn("Quantity for SK6 RED 7/10", "2");
    await typeIn("Quantity for SK6 BLUE 7/10", "1");
    await typeIn("Quantity for SK6 RED 4/6", "1");
    // Gatepass and bill in one (owner, 18 Dec 2026): no separate lines table while writing, the price is in the grid.
    expect(screen.queryByTestId("bill-lines")).toBeNull();
    await waitFor(() => expect(lineFigure(`${copy.billing.pairRate} SK6 7/10`)).toBe("550"));
    expect(lineFigure(`${copy.billing.pairRate} SK6 4/6`)).toBe("500");

    await typeIn(text.billLessLabel, "20");
    expect(lineFigure(`${copy.billing.pairLess} SK6 7/10`)).toBe("20");
    expect(lineFigure(`${copy.billing.pairLess} SK6 4/6`)).toBe("20");

    await typeIn(`${copy.billing.pairLess} SK6 4/6`, "15");
    expect(lineFigure(`${copy.billing.pairLess} SK6 7/10`)).toBe("20");
    expect(lineFigure(`${copy.billing.pairLess} SK6 4/6`)).toBe("15");

    await typeIn(text.customerLabel, "Ali");
    await act(async () => { fireEvent.click(screen.getByTestId("bill-save")); });
    await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: text.saveUnpaid })); });
    await waitFor(() => expect(api.saveShowroomBill).toHaveBeenCalled());
    expect(api.saveShowroomBill.mock.calls[0][0]).toMatchObject({
      customerName: "Ali",
      billLessPerPairPaisa: 2_000,
      items: [{ productVariantId: "v-blue-710", cartons: 2 }, { productVariantId: "v-red-710", cartons: 4 }, { productVariantId: "v-red-46", cartons: 2 }],
      lines: [
        // In the store's size order (compareSizes: 7/10 before 4/6), as the factory's bill.
        { article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 55_000, lessPerPairPaisa: 2_000 },
        { article: "SK6", size: "4/6", priceType: "NORMAL", pairRatePaisa: 50_000, lessPerPairPaisa: 1_500 },
      ],
    });
    // Saved shows on the button for a moment (ProgressButton DONE_MS), then the saved bill opens.
    expect(screen.getByTestId("payment-confirm")).toHaveTextContent(copy.common.saved);
    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("SHRMBILL-00001"), { timeout: 2000 });
  });

  it("typing the bill's less again puts it back on every line", async () => {
    showPage();
    await addSk6();
    await typeIn("Quantity for SK6 RED 7/10", "1");
    await screen.findByLabelText(`${copy.billing.pairLess} SK6 7/10`);
    await typeIn(text.billLessLabel, "20");
    await typeIn(`${copy.billing.pairLess} SK6 7/10`, "10");
    await typeIn(text.billLessLabel, "25");
    expect(lineFigure(`${copy.billing.pairLess} SK6 7/10`)).toBe("25");
  });

  it("says in words when a colour asks for more than the showroom holds, and does not save", async () => {
    showPage();
    await addSk6();
    await typeIn("Quantity for SK6 RED 4/6", "3");
    expect(await screen.findByTestId("cash-bill-short")).toHaveTextContent("SK6 4/6 RED");
    expect(screen.getByTestId("bill-save")).toBeDisabled();
  });

  it("edits a saved bill's less: the bill's less goes on every line, the cartons stay, and it says who edited it", async () => {
    api.listShowroomBills.mockResolvedValue({ accepted: true, page: { bills: [bill()], total: 1, page: 1, pages: 1 } });
    showPage();
    await waitFor(() => expect(screen.getByRole("button", { name: /previous/i })).toBeEnabled());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /previous/i })); });
    await act(async () => { fireEvent.click(await screen.findByTestId("edit-bill")); });
    expect(screen.getByText(text.editingTag)).toBeInTheDocument();
    expect(lineFigure(`${copy.billing.pairLess} SK6 7/10`)).toBe("20");
    await typeIn(text.billLessLabel, "30");
    expect(lineFigure(`${copy.billing.pairLess} SK6 7/10`)).toBe("30");
    expect(screen.queryByLabelText(`${copy.billing.dozens} SK6 7/10`)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId("bill-save")); });
    await waitFor(() => expect(api.editShowroomBill).toHaveBeenCalled());
    expect(api.editShowroomBill.mock.calls[0][0]).toEqual({
      billId: "b-1", customerName: "Ali", customerPhone: "0300", bookNo: "", remarks: "", billLessPerPairPaisa: 3_000,
      lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 55_000, lessPerPairPaisa: 3_000 }],
    });
    expect(await screen.findByTestId("cash-bill-edited")).toHaveTextContent("showroom");
    expect(screen.queryByTestId("bill-save")).toBeNull();
  });

  it("opens the bill a Showroom Cash Sales row was pressed on", async () => {
    render(<NotificationsProvider><CashCustomerBillingPage openBillId="b-1" onLeave={vi.fn()} /></NotificationsProvider>);
    expect(await screen.findByTestId("voucher-number")).toHaveTextContent("SHRMBILL-00001");
    expect(api.getShowroomBill).toHaveBeenCalledWith("b-1");
    expect(screen.getByTestId("edit-bill")).toBeInTheDocument();
  });

  it("opens a saved bill by number read only, and cancels it with a reason", async () => {
    api.listShowroomBills.mockResolvedValue({ accepted: true, page: { bills: [bill()], total: 1, page: 1, pages: 1 } });
    showPage();
    await waitFor(() => expect(screen.getByRole("button", { name: /previous/i })).toBeEnabled());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /previous/i })); });
    expect(await screen.findByTestId("voucher-number")).toHaveTextContent("SHRMBILL-00001");
    expect(screen.queryByTestId("bill-save")).toBeNull();
    expect(lineFigure(text.billLessLabel)).toBe("20");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: text.cancelBill })); });
    await typeIn(text.cancelReasonLabel, "wrong rate");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: text.cancel })); });
    await waitFor(() => expect(api.cancelShowroomBill).toHaveBeenCalledWith({ billId: "b-1", reason: "wrong rate" }));
    expect(await screen.findByText(/wrong rate/)).toBeInTheDocument();
  });
it("takes payment in more than one way: online needs its ID, cash over the bill is change, and the typed amounts are sent", async () => {
    showPage();
    await addSk6();
    await typeIn("Quantity for SK6 RED 7/10", "1");
    await waitFor(() => expect(lineFigure(`${copy.billing.pairRate} SK6 7/10`)).toBe("550"));
    await typeIn(text.customerLabel, "Ali");
    await act(async () => { fireEvent.click(screen.getByTestId("bill-save")); });
    expect(screen.getByRole("dialog")).toHaveTextContent(text.paymentTitle);
    await typeIn(pay.amountLabel(1), "5000");
    expect(screen.getByRole("status", { name: pay.restLabel("1,600.00") })).toHaveTextContent(pay.due);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: pay.addPayment })); });
    await typeIn(pay.amountLabel(2), "2000");
    expect(screen.getByRole("alert")).toHaveTextContent(/account title/);
    fireEvent.change(screen.getByLabelText(pay.methodLabel(2)), { target: { value: "ONLINE" } });
    expect(screen.queryByLabelText(pay.detailLabel(2, copy.cashVoucher.detail.bankAccountTitle))).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(/reference number/);
    expect(screen.getByTestId("payment-confirm")).toBeDisabled();
    await typeIn(pay.detailLabel(2, copy.cashVoucher.detail.onlineFrom), "0300 1234567");
    await typeIn(pay.detailLabel(2, copy.cashVoucher.detail.referenceNo), "TRX1");
    expect(screen.getByText(pay.change).nextSibling).toHaveTextContent("Rs. 400.00");
    expect(screen.queryByRole("status", { name: /^Still owed:/ })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId("payment-confirm")); });
    await waitFor(() => expect(api.saveShowroomBill).toHaveBeenCalled());
    expect(api.saveShowroomBill.mock.calls[0][0].payments).toEqual([
      { method: "CASH", amountPaisa: 500_000, details: {} }, { method: "ONLINE", amountPaisa: 200_000, details: { onlineFrom: "0300 1234567", referenceNo: "TRX1" } },
    ]);
  });

  it("a payment row set to Rest lets the leftover go: worked out, no amount typed, sent as the rest let go", async () => {
    showPage();
    await addSk6();
    await typeIn("Quantity for SK6 RED 7/10", "1");
    await waitFor(() => expect(lineFigure(`${copy.billing.pairRate} SK6 7/10`)).toBe("550"));
    await typeIn(text.customerLabel, "Ali");
    await act(async () => { fireEvent.click(screen.getByTestId("bill-save")); });
    await typeIn(pay.amountLabel(1), "5000");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: pay.addPayment })); });
    fireEvent.change(screen.getByLabelText(pay.methodLabel(2)), { target: { value: "REST" } });
    expect(screen.queryByLabelText(pay.amountLabel(2))).toBeNull();
    expect(screen.getByRole("status", { name: pay.letGoLabel("1,600.00") })).toHaveTextContent(pay.restBadge);
    expect(screen.queryByRole("status", { name: /^Still owed:/ })).toBeNull();
    expect(screen.getByTestId("payment-confirm")).toBeEnabled();
    await act(async () => { fireEvent.click(screen.getByTestId("payment-confirm")); });
    await waitFor(() => expect(api.saveShowroomBill).toHaveBeenCalled());
    expect(api.saveShowroomBill.mock.calls[0][0].payments).toEqual([
      { method: "CASH", amountPaisa: 500_000, details: {} }, { method: "REST", amountPaisa: 160_000, details: {} },
    ]);
    const receipt = await screen.findByRole("group", { name: copy.showroomReceipt.label("SHRMBILL-00001") });
    expect(screen.getByTestId("bill-summary")).toHaveTextContent(copy.showroomReceipt.printing);
    fireEvent.pointerDown(receipt);
    expect(screen.getByTestId("bill-summary")).toHaveTextContent(copy.showroomReceipt.savedTitle("SHRMBILL-00001"));
    expect(receipt).toHaveTextContent(/SK6 · 7\/10/);
    expect(receipt).not.toHaveTextContent(/less/i);
  });

  it("receives the rest on a saved bill that still owes money", async () => {
    api.listShowroomBills.mockResolvedValue({ accepted: true, page: { bills: [bill()], total: 1, page: 1, pages: 1 } });
    api.receiveShowroomPayment = vi.fn().mockResolvedValue({ accepted: true, bill: bill({ paidPaisa: 1_908_000, duePaisa: 0, paidState: "PAID" }) });
    showPage();
    await waitFor(() => expect(screen.getByRole("button", { name: /previous/i })).toBeEnabled());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /previous/i })); });
    expect(await screen.findByText(pay.states.UNPAID)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: pay.receiveTitle })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: pay.payRestLabel(1) })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: pay.receive })); });
    expect(api.receiveShowroomPayment).toHaveBeenCalledWith(expect.objectContaining({ billId: "b-1", payments: [{ method: "CASH", amountPaisa: 1_908_000, details: {} }] }));
    expect(api.receiveShowroomPayment.mock.calls[0][0].requestId).toMatch(/^[0-9a-f-]{36}$/);
    const receipt = await screen.findByRole("group", { name: copy.showroomReceipt.label("SHRMBILL-00001") });
    expect(receipt).toHaveTextContent(`✓ ${pay.paidInFull}`);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: copy.showroomReceipt.done })); });
    await waitFor(() => expect(screen.queryByRole("group", { name: copy.showroomReceipt.label("SHRMBILL-00001") })).toBeNull());
    expect(screen.getByTestId("bill-summary")).toBeInTheDocument();
    expect(await screen.findByText(pay.states.PAID)).toBeInTheDocument();
  });

  it("bills a Showroom-allowed party on credit: its rules give each line its less, no Bill Less box, no payment taken", async () => {
    showPage();
    await addSk6();
    await typeIn("Quantity for SK6 RED 7/10", "1");
    const picker = screen.getByRole("combobox", { name: text.buyerLabel });
    await act(async () => { fireEvent.focus(picker); });
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: /HAMZA TRADERS/ })); });
    expect(screen.queryByLabelText(text.customerLabel)).toBeNull();
    expect(screen.queryByLabelText(text.billLessLabel)).toBeNull();
    expect(screen.getByText(text.partyOnCredit("HAMZA TRADERS"))).toBeInTheDocument();
    expect(screen.getByTestId("payment-term")).toHaveTextContent("Credit");
    await waitFor(() => expect(lineFigure(`${copy.billing.pairLess} SK6 7/10`)).toBe("25"));
    expect(api.resolveProductDiscountWithPrice).toHaveBeenCalledWith("p-hamza", expect.stringMatching(/710$/), 550);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: text.saveOnCredit })); });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(api.saveShowroomBill).toHaveBeenCalled());
    expect(api.saveShowroomBill.mock.calls[0][0]).toMatchObject({ partyId: "p-hamza", customerName: "", payments: [],
      lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 55_000, lessPerPairPaisa: 2_500 }] });
  });
});
