import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";
import { PendingSupplierBillsPage } from "./PendingSupplierBillsPage";
import { SupplierBillPage } from "./SupplierBillPage";
import { billTotalPaisa, decodeBillTarget, encodeBillTarget, pricesOf } from "./supplierBillDraft";

// Pending Supplier Bills (owner, 13 Dec 2026): the store's deliveries from suppliers, each opened as a bill already
// filled with its materials and quantities, so only the prices are typed.

const list = copy.pendingSupplierBills;
const bill = copy.supplierBill;

const PENDING = [
  { kind: "RECEIVING_SESSION", id: "s-1", code: "RMI-000194", partyId: "p-1", partyName: "AHMED RUBBER", date: "2026-12-13", materials: 2, packets: 14, wait: null },
  { kind: "RECEIVING_SESSION", id: "s-2", code: "RMI-000195", partyId: "p-2", partyName: "NOOR PVC", date: "2026-12-13", materials: 1, packets: 3, wait: "STILL_RECEIVING" },
];
const SOURCE = {
  kind: "RECEIVING_SESSION", id: "s-1", code: "RMI-000194", partyId: "p-1", partyName: "AHMED RUBBER", date: "2026-12-13", wait: null, billId: null,
  lines: [
    { itemId: "i-eva", itemName: "EVA SHEET", quantity: 120, unitCode: "KG", costPrice: 450 },
    { itemId: "i-glue", itemName: "GLUE", quantity: 2.5, unitCode: "LTR", costPrice: null },
  ],
};
const SAVED = {
  id: "v-1", voucherNumber: "PV-000012", partyId: "p-1", partyName: "AHMED RUBBER", voucherDate: "2026-12-13", bookNo: "", referenceNo: "", remarks: "",
  totalQuantity: 122.5, totalAmount: 54_300, status: "FINALIZED", sourceKind: "RECEIVING_SESSION", sourceId: "s-1", createdAt: "", updatedAt: "",
  lineItems: [
    { id: "l-1", itemId: "i-eva", itemCode: "EVA", displayName: "EVA SHEET", unitCode: "KG", quantity: 120, unitPrice: 450, totalPrice: 54_000 },
    { id: "l-2", itemId: "i-glue", itemCode: "GLUE", displayName: "GLUE", unitCode: "LTR", quantity: 2.5, unitPrice: 120, totalPrice: 300 },
  ],
};

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    listPendingSupplierBills: vi.fn(async () => PENDING),
    listPurchaseVouchers: vi.fn(async () => ({ rows: [], total: 0, page: 1, pageSize: 25 })),
    getSupplierBillSource: vi.fn(async () => SOURCE),
    getPurchaseVoucher: vi.fn(async () => SAVED),
    createSupplierBill: vi.fn(async () => ({ accepted: true, id: "v-1", voucherNumber: "PV-000012" })),
    repriceSupplierBill: vi.fn(async () => ({ accepted: true })),
    deletePurchaseVoucher: vi.fn(async () => ({ accepted: true })),
    onDataChanged: vi.fn(() => () => undefined),
  };
  Object.defineProperty(window, "desktop", { value: { versions: {}, api }, configurable: true });
});

const showBill = async (target: string, onNavigate = vi.fn()) => {
  await act(async () => { render(<NotificationsProvider><SupplierBillPage target={target} onNavigate={onNavigate} /></NotificationsProvider>); });
  return onNavigate;
};

describe("supplier bill draft", () => {
  it("carries the delivery or bill in the route id, and refuses anything else", () => {
    expect(decodeBillTarget(encodeBillTarget({ kind: "HAND_VOUCHER", id: "h-1" }))).toEqual({ kind: "HAND_VOUCHER", id: "h-1" });
    expect(decodeBillTarget("BILL:v-1")).toEqual({ kind: "BILL", id: "v-1" });
    expect(decodeBillTarget("SALE:x")).toBeNull();
    expect(decodeBillTarget(undefined)).toBeNull();
  });

  it("totals in paisa and names the first material without a price", () => {
    const lines = [{ key: "a", name: "EVA", quantity: 2.5, unitCode: "KG", price: "10.10" }, { key: "b", name: "GLUE", quantity: 3, unitCode: "LTR", price: "" }];
    expect(billTotalPaisa(lines)).toBe(2525);
    expect(pricesOf(lines)).toEqual({ ok: false, reason: bill.priceMissing("GLUE") });
    expect(pricesOf([lines[0]!])).toEqual({ ok: true, prices: { a: 10.1 } });
  });
});

describe("Pending Supplier Bills", () => {
  it("lists the deliveries; a ready one opens its bill, one still receiving says so", async () => {
    const onNavigate = vi.fn();
    await act(async () => { render(<PendingSupplierBillsPage onNavigate={onNavigate} />); });
    const table = screen.getByRole("table", { name: list.pendingLabel });
    expect(within(table).getByText(list.wait.STILL_RECEIVING)).toBeInTheDocument();
    expect(within(table).getByRole("button", { name: list.openRow("RMI-000195") })).toBeDisabled();
    fireEvent.click(within(table).getByRole("button", { name: list.openRow("RMI-000194") }));
    expect(onNavigate).toHaveBeenCalledWith("supplier-bill", "RECEIVING_SESSION:s-1");
  });

  it("explains when nothing is waiting, and offers Retry when the list cannot be read", async () => {
    api.listPendingSupplierBills.mockResolvedValueOnce("nonsense").mockResolvedValueOnce([]);
    await act(async () => { render(<PendingSupplierBillsPage onNavigate={vi.fn()} />); });
    expect(screen.getByText(list.failed)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Retry/i })); });
    expect(screen.getByText(list.emptyTitle)).toBeInTheDocument();
  });
});

describe("Supplier bill", () => {
  it("opens a delivery with its materials and cost prices; Save sends only prices", async () => {
    const onNavigate = await showBill("RECEIVING_SESSION:s-1");
    expect(screen.getByText("EVA SHEET")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: bill.priceLabel("EVA SHEET") })).toHaveValue("450");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: bill.save })); });
    expect(screen.getByRole("alert")).toHaveTextContent(bill.priceMissing("GLUE"));
    expect(api.createSupplierBill).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: bill.priceLabel("GLUE") }), { target: { value: "120" } });
    expect(screen.getByTestId("supplier-bill-total")).toHaveTextContent("54,300");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: bill.save })); });
    expect(api.createSupplierBill).toHaveBeenCalledWith(expect.objectContaining({ kind: "RECEIVING_SESSION", sourceId: "s-1", prices: { "i-eva": 450, "i-glue": 120 } }));
    expect(onNavigate).toHaveBeenCalledWith("pending-supplier-bills");
  });

  it("opens a delivery already billed as its bill, so it is never billed twice", async () => {
    api.getSupplierBillSource.mockResolvedValue({ ...SOURCE, billId: "v-1" });
    await showBill("RECEIVING_SESSION:s-1");
    expect(screen.getByRole("heading", { name: bill.editTitle("PV-000012") })).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: bill.saveChanges })); });
    expect(api.repriceSupplierBill).toHaveBeenCalledWith("v-1", expect.objectContaining({ prices: { "l-1": 450, "l-2": 120 } }));
    expect(api.createSupplierBill).not.toHaveBeenCalled();
  });

  it("shows the store's refusal and stays open", async () => {
    api.createSupplierBill.mockResolvedValue({ accepted: false, reason: "This delivery is already on a bill." });
    api.getSupplierBillSource.mockResolvedValue({ ...SOURCE, lines: [SOURCE.lines[0]] });
    const onNavigate = await showBill("RECEIVING_SESSION:s-1");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: bill.save })); });
    expect(screen.getByRole("alert")).toHaveTextContent("already on a bill");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("says when the delivery is not on this computer", async () => {
    api.getSupplierBillSource.mockResolvedValue(null);
    await showBill("HAND_VOUCHER:h-9");
    expect(screen.getByText(bill.notFoundTitle)).toBeInTheDocument();
  });
});
