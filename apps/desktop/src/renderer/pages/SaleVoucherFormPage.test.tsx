import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaleVoucherFormPage } from "./SaleVoucherFormPage";
import { copy } from "../config/copy";
import { NotificationsProvider } from "../state/NotificationsContext";
import { NotificationCenter } from "../components/layout/NotificationCenter";
import type { SaleVoucher } from "../types/desktopApi";

// Saved bills: opening one by id, walking them with ‹ › and "Go to #", updating and deleting.
// Drafting a bill from a gatepass is covered in SaleVoucherFormPage.gatepass.test.tsx.

const party = { id: "p-1", partyCode: "P-0001", partyName: "ABC Traders", partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE", createdAt: "2024-01-01", balanceLimit: null };

const voucher = (id: string, voucherNumber: string): SaleVoucher => ({
  id, voucherNumber, partyId: "p-1", partyName: "ABC Traders",
  voucherDate: "2026-09-19", bookNo: "B1", subPartyName: null, subPartyNumber: null, remarks: null,
  totalQuantity: 1, totalAmount: 1800, status: "DRAFT",
  lineItems: [{ id: `li-${id}`, productVariantId: "prod-1", quantity: 1, priceType: "NORMAL" as const, unitPrice: 150, discount: 0, discountPerPair: 0, discountSource: "NONE" as const, totalPrice: 1800, article: "SK30", color: "Blue", size: "M" }],
  createdAt: "2026-09-19", updatedAt: "2026-09-19",
});

const listRow = (id: string, voucherNumber: string) => ({ id, voucherNumber, partyName: "ABC Traders", voucherDate: "2026-09-19", bookNo: "B1", subPartyName: null, totalQuantity: 1, totalAmount: 1800, status: "DRAFT", createdAt: "2026-09-19" });

function setupDesktop(overrides: Record<string, unknown> = {}) {
  const api = {
    listSaleVouchers: vi.fn(async (query: { search?: string }) => {
      const rows = [listRow("v-1", "7"), listRow("v-2", "8")].filter((row) => !query.search || row.voucherNumber === query.search);
      return { rows, total: rows.length, page: 1, pageSize: 1000 };
    }),
    getSaleVoucher: vi.fn(async (id: string) => (id === "v-1" ? voucher("v-1", "7") : id === "v-2" ? voucher("v-2", "8") : null)),
    getParty: vi.fn(async () => party),
    getCurrentPartyBalance: vi.fn(async () => 12000),
    // This computer holds Accounts, so balances show (features/parties/ledgerVisibility.ts).
    getHeldLeases: vi.fn(async () => ["ACCOUNTS"]),
    resolveProductDiscountWithPrice: vi.fn(async () => ({ discountPerPair: 0, source: "NONE" })),
    updateSaleVoucher: vi.fn(async () => ({ accepted: true })),
    updateVoucherLineItem: vi.fn(async () => ({ accepted: true })),
    deleteSaleVoucher: vi.fn(async () => ({ accepted: true, cancelled: true, reversedEventCount: 0, ambiguousDispatchEventIds: [] })),
    ...overrides,
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
  return api;
}

const renderPage = (props: { voucherId?: string } = {}) =>
  render(
    <NotificationsProvider>
      <SaleVoucherFormPage {...props} onNavigate={() => undefined} />
      <NotificationCenter />
    </NotificationsProvider>
  );

afterEach(() => {
  vi.restoreAllMocks();
});

/** Types into a SearchSelect by its label and picks the first option. */
const choose = async (label: string, text: string) => {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
  });
  const listbox = await within(input.closest(".gp-select") as HTMLElement).findByRole("listbox");
  await act(async () => {
    fireEvent.mouseDown(within(listbox).getAllByRole("option")[0]);
  });
};

describe("SaleVoucherFormPage", () => {
  it("Make B Bill: no gatepass; party, then article + size on its MIX product at the B price, no less, saved as one B bill (owner, 28 Dec 2026)", async () => {
    const stockRow = (id: string, color: string) => ({ productVariantId: id, article: "SK12", color, size: "7/10", groupName: null, storeQuantity: 0, reservedQuantity: 0, reflectedQuantity: 0 });
    const getSaleableVariant = vi.fn(async (id: string) => ({ id, articleSizeId: "as-1", article: "SK12", size: "7/10", color: "MIX", sellingPrice: 550, bTypePrice: 380, bTypeBasePrice: 550, stockQuantity: 0, articleSeriesId: null, productGroupId: null }));
    const createManualSaleVoucher = vi.fn(async (_input: { partyId: string; lines: unknown[] }) => ({ accepted: true, id: "v-b", voucherNumber: "1", outcome: "CREATED" }));
    setupDesktop({
      listSaleVouchers: vi.fn(async () => ({ rows: [], total: 0, page: 1, pageSize: 1000 })),
      listParties: vi.fn(async () => ({ rows: [party], total: 1, page: 1, pageSize: 1000 })),
      listGatepassStoreStock: vi.fn(async () => ({ accepted: true, rows: [stockRow("v-black", "BLACK"), stockRow("v-mix", "MIX")] })),
      getBStock: vi.fn(async () => ({ accepted: true, totalCartons: -4, rows: [{ article: "SK12", size: "7/10", cartons: -4 }] })),
      getSaleableVariant,
      createManualSaleVoucher,
      getSaleVoucher: vi.fn(async () => null),
    });
    renderPage();
    await userEvent.click(await screen.findByTestId("bill-make-b"));
    await choose("Party", "abc");
    await choose("Article + size", "sk12");

    await waitFor(() => expect(screen.getAllByTestId("bill-line")).toHaveLength(1));
    // The cursor lands on the new line's dozens; "/" from there goes back to the article box (owner, 29 Dec 2026).
    await waitFor(() => expect(screen.getByLabelText(`${copy.billing.dozens} SK12 7/10`)).toHaveFocus());
    await userEvent.keyboard("/");
    expect(document.getElementById("b-bill-article")).toHaveFocus();
    expect(screen.getByLabelText(`${copy.billing.dozens} SK12 7/10`)).toHaveValue("1");
    expect(getSaleableVariant).toHaveBeenCalledWith("v-mix");
    expect(screen.getByLabelText("Rate / pair SK12 7/10")).toHaveValue("380");
    expect(screen.queryByLabelText("Price type for SK12 7/10")).not.toBeInTheDocument();
    expect(screen.getByTitle("B-TYPE")).toHaveTextContent("B");
    expect(screen.getByRole("columnheader", { name: "A Rate" })).toBeInTheDocument();
    expect(screen.getByTestId("bill-line-a-rate")).toHaveTextContent("550");
    expect(screen.getByTestId("bill-line-base-rate")).toHaveTextContent("550");
    expect(screen.queryByRole("columnheader", { name: "Ctn" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: copy.billing.pairLess })).not.toBeInTheDocument();
    expect(screen.queryByText(copy.billing.discount)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Make B Bill/ })).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("bill-save"));
    await waitFor(() => expect(createManualSaleVoucher).toHaveBeenCalledTimes(1));
    const sent = createManualSaleVoucher.mock.calls[0][0];
    expect(sent.partyId).toBe("p-1");
    expect(sent.lines).toEqual([{ productVariantId: "v-mix", quantity: 1, unitPrice: 380, discount: 0, priceType: "B_TYPE" }]);
  });

  it("a saved B bill opens in the B layout: B after the article, A and 7/10 rates, no type, cartons or less (owner, 29 Dec 2026)", async () => {
    const saved = voucher("v-1", "7");
    const bLine = { ...saved.lineItems[0]!, priceType: "B_TYPE" as const, unitPrice: 380 };
    setupDesktop({
      getSaleVoucher: vi.fn(async () => ({ ...saved, lineItems: [bLine] })),
      getSaleableVariant: vi.fn(async (id: string) => ({ id, articleSizeId: "as-1", article: "SK30", size: "M", color: "MIX", sellingPrice: 550, bTypePrice: 380, bTypeBasePrice: 660, stockQuantity: 0, articleSeriesId: null, productGroupId: null })),
    });
    renderPage({ voucherId: "v-1" });
    await waitFor(() => expect(screen.getByTestId("bill-line-base-rate")).toHaveTextContent("660"));
    expect(screen.getByTestId("bill-line-a-rate")).toHaveTextContent("550");
    expect(screen.getByTitle("B-TYPE")).toHaveTextContent("B");
    expect(screen.queryByLabelText("Price type for SK30 M")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Ctn" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: copy.billing.pairLess })).not.toBeInTheDocument();
    expect(screen.queryByText(copy.billing.discount)).not.toBeInTheDocument();
  });

  it("opens a saved bill by id: number, party, one line per article + size (no colour), and the date fixed", async () => {
    setupDesktop();
    renderPage({ voucherId: "v-1" });

    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("7"));
    expect(screen.getByTestId("party-card")).toHaveTextContent("ABC Traders");
    await waitFor(() => expect(screen.getByTestId("party-balance")).toHaveTextContent("Rs 12,000"));
    const rows = screen.getAllByTestId("bill-line");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText("SK30")).toBeInTheDocument();
    expect(within(rows[0]).queryByText("Blue")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Date")).toBeDisabled();
    expect(screen.getByTestId("print-voucher")).toBeEnabled();
    expect(screen.getByTestId("bill-totals")).toHaveTextContent("Rs 1,800.00");
  });

  it("walks the saved bills with ‹ ›, past the last one shows the gatepass picker, and Go to # jumps", async () => {
    const api = setupDesktop();
    renderPage({ voucherId: "v-1" });
    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("7"));

    await userEvent.click(screen.getByTestId("voucher-next"));
    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("8"));

    await userEvent.click(screen.getByTestId("voucher-next"));
    await screen.findByTestId("bill-empty");
    expect(screen.getByTestId("voucher-number")).toHaveTextContent("9");
    expect(screen.getByTestId("bill-save")).toBeDisabled();

    await userEvent.click(screen.getByTestId("voucher-prev"));
    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("8"));

    fireEvent.change(screen.getByTestId("voucher-number-input"), { target: { value: "7" } });
    await userEvent.click(screen.getByTestId("voucher-go"));
    await waitFor(() => expect(api.getSaleVoucher).toHaveBeenLastCalledWith("v-1"));
    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("7"));
  });

  it("Update saves the header and every line through the backend, which is the authority on the discount", async () => {
    const api = setupDesktop();
    renderPage({ voucherId: "v-1" });
    await waitFor(() => expect(screen.getByTestId("voucher-number")).toHaveTextContent("7"));

    fireEvent.change(screen.getByLabelText("Book No"), { target: { value: "B2" } });
    fireEvent.change(screen.getByLabelText("Dzn SK30 M"), { target: { value: "2" } });
    await userEvent.click(screen.getByRole("button", { name: /Update Voucher/ }));

    await waitFor(() => expect(api.updateSaleVoucher).toHaveBeenCalledWith("v-1", { bookNo: "B2", subPartyNameUrdu: "", remarks: "" }));
    expect(api.updateVoucherLineItem).toHaveBeenCalledWith("li-v-1", { productVariantId: "prod-1", quantity: 2, unitPrice: 150, discount: 0, priceType: "NORMAL" });
    expect(await screen.findByText("Voucher #7 saved")).toBeInTheDocument();
  });

  // The data layer (packages/data) already reverses attributed dispatch events and reports
  // reversedEventCount/ambiguousDispatchEventIds; these tests only verify the renderer shows
  // the right toast for each case, not the underlying reversal logic.

  it("shows the existing success toast when a voucher deletes cleanly (no ambiguous events)", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    setupDesktop({ deleteSaleVoucher: vi.fn().mockResolvedValue({ accepted: true, cancelled: true, reversedEventCount: 2, ambiguousDispatchEventIds: [] }) });
    renderPage({ voucherId: "v-1" });

    const deleteButton = await screen.findByRole("button", { name: /delete voucher/i });
    await userEvent.click(deleteButton);

    expect(await screen.findByText("Voucher #7 deleted")).toBeInTheDocument();
    expect(screen.queryByText(/review needed/i)).not.toBeInTheDocument();
    // The deleted number stays on screen; the desk is back at the gatepass picker.
    expect(screen.getByTestId("voucher-number")).toHaveTextContent("7");
    expect(screen.getByTestId("bill-empty")).toBeInTheDocument();
  });

  it("warns instead of celebrating when the voucher deletes but legacy dispatch events are ambiguous", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    setupDesktop({ deleteSaleVoucher: vi.fn().mockResolvedValue({ accepted: true, cancelled: true, reversedEventCount: 1, ambiguousDispatchEventIds: ["evt-1", "evt-2"] }) });
    renderPage({ voucherId: "v-1" });

    const deleteButton = await screen.findByRole("button", { name: /delete voucher/i });
    await userEvent.click(deleteButton);

    expect(await screen.findByText(/review needed/i)).toBeInTheDocument();
    const warningBody = screen.getByText(/could not be automatically matched/i);
    expect(warningBody.textContent).toMatch(/2 older dispatch scans/i);
    expect(warningBody.textContent).toMatch(/NOT reversed/);
    // This is a successful deletion with a follow-up warning, not a failure — the plain
    // "deleted" success toast is simply superseded by the more informative warning, and
    // nothing here should claim the ambiguous events themselves were reversed.
    expect(screen.queryByText("Voucher #7 deleted")).not.toBeInTheDocument();
  });
});
