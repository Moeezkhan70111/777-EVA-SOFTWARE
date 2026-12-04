import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";
import type { ClaimVoucher } from "../../types/desktopApi";
import { ClaimVoucherPage } from "./ClaimVoucherPage";

// Owner, 28 Nov 2026: "i select article how many pairs and it calculates the claim ... rate 550 less is 30 and 2 pairs
// are claim: (550 − 30) × 2". The rate comes from the size, the less from the customer's discount policy.

const words = copy.claimVoucher;
const SIZES = [{ id: "s-710", article: "SK6", size: "7/10", groupName: "EVR GENTS", sellingPricePaisa: 55_000 }, { id: "s-13", article: "SK6", size: "1/3", groupName: "EVR GENTS", sellingPricePaisa: 42_000 }];
const SAVED: ClaimVoucher = {
  id: "c-1", voucherNumber: 41, partyId: "p-1", partyName: "MUMTAZ CHAPPAL KARACHI", voucherDate: "2026-11-28", remarks: "", status: "ACTIVE", totalPaisa: 104_000,
  items: [{ articleSizeId: "s-710", article: "SK6", size: "7/10", description: "", pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000, amountPaisa: 104_000 }],
};

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    listParties: vi.fn(async () => ({ rows: [{ id: "p-1", partyName: "MUMTAZ CHAPPAL KARACHI", partyType: "CUSTOMER", city: "Karachi", status: "ACTIVE" }], total: 1, page: 1, pageSize: 2000 })),
    listClaimArticleSizes: vi.fn(async () => ({ accepted: true, value: SIZES })),
    getClaimPrices: vi.fn(async (partyId: string) => ({ accepted: true, value: { ratePaisa: 55_000, lessPaisa: partyId ? 3_000 : 0 } })),
    getCurrentPartyBalance: vi.fn(async () => 50_000),
    createClaimVoucher: vi.fn(async () => ({ accepted: true, id: "c-1", voucherNumber: 41, outcome: "CREATED" })),
    getClaimVoucherByNumber: vi.fn(async () => ({ accepted: true, value: SAVED })),
    getClaimVoucher: vi.fn(async () => ({ accepted: true, value: SAVED })),
    deleteCashVoucher: vi.fn(async () => ({ accepted: true })),
  };
  Object.defineProperty(window, "desktop", { value: { versions: {}, api }, configurable: true });
});

const show = () => render(<NotificationsProvider><ClaimVoucherPage /></NotificationsProvider>);

const pick = async (name: string, option: RegExp) => {
  const box = await screen.findByRole("combobox", { name });
  const field = box.closest(".pv-item-combobox") as HTMLElement;
  await act(async () => { fireEvent.click(within(field as HTMLElement).getByRole("button", { name: "Show options" })); });
  await act(async () => { fireEvent.click(screen.getByRole("option", { name: option })); });
};

describe("Claim Voucher", () => {
  it("fills the rate and the customer's less, works out (rate − less) × pairs, and saves it in paisa", async () => {
    show();
    await pick(words.customer, /MUMTAZ/);
    await pick(`${words.columns.article} 1`, /SK6 · 7\/10/);
    await waitFor(() => expect(screen.getByLabelText(`${words.columns.rate} 1`)).toHaveValue("550"));
    expect(screen.getByLabelText(`${words.columns.less} 1`)).toHaveValue("30");
    expect(screen.getByRole("button", { name: words.save })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(`${words.columns.pairs} 1`), { target: { value: "2" } });
    expect(screen.getByTestId("claim-amount-1")).toHaveTextContent("1,040");
    expect(screen.getByTestId("claim-total")).toHaveTextContent("1,040");

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: words.save })); });
    expect(api.createClaimVoucher).toHaveBeenCalledWith(expect.objectContaining({
      partyId: "p-1", items: [{ articleSizeId: "s-710", pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }],
    }));
    expect(await screen.findByRole("heading", { name: words.viewing(41) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: words.cancelClaim })).toBeInTheDocument();
  });

  it("says why a line cannot be claimed, and keeps Save off", async () => {
    show();
    await pick(words.customer, /MUMTAZ/);
    await pick(`${words.columns.article} 1`, /SK6 · 7\/10/);
    await waitFor(() => expect(screen.getByLabelText(`${words.columns.less} 1`)).toHaveValue("30"));
    fireEvent.change(screen.getByLabelText(`${words.columns.pairs} 1`), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(`${words.columns.less} 1`), { target: { value: "600" } });
    expect(screen.getByRole("alert")).toHaveTextContent("smaller than the pair rate");
    expect(screen.getByRole("button", { name: words.save })).toBeDisabled();
  });

  // Owner, 3 Dec 2026: "it is not necessary that claim is always of pairs. sometimes it just requires a manual description".
  it("takes a claim in words with its amount, beside an article line, and saves both in paisa", async () => {
    show();
    await pick(words.customer, /MUMTAZ/);
    await pick(`${words.columns.article} 1`, /SK6 · 7\/10/);
    await waitFor(() => expect(screen.getByLabelText(`${words.columns.less} 1`)).toHaveValue("30"));
    fireEvent.change(screen.getByLabelText(`${words.columns.pairs} 1`), { target: { value: "2" } });

    fireEvent.click(screen.getByRole("button", { name: words.addDescription }));
    fireEvent.change(screen.getByLabelText(`${words.columns.description} 2`), { target: { value: "Freight on returned cartons" } });
    expect(screen.getByRole("button", { name: words.save })).toBeDisabled();
    expect(screen.getByText(words.finishLines)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(`${words.columns.amount} 2`), { target: { value: "2500" } });
    expect(screen.getByTestId("claim-total")).toHaveTextContent("3,540");

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: words.save })); });
    expect(api.createClaimVoucher).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ articleSizeId: "s-710", pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }, { description: "Freight on returned cartons", amountPaisa: 250_000 }],
    }));
  });

  it("shows a saved claim in words across the article columns", async () => {
    api.getClaimVoucher.mockResolvedValueOnce({ accepted: true, value: { ...SAVED, totalPaisa: 250_000,
      items: [{ articleSizeId: null, article: "", size: "", description: "Freight on returned cartons", pairs: 1, ratePaisa: 250_000, lessPaisa: 0, amountPaisa: 250_000 }] } });
    render(<NotificationsProvider><ClaimVoucherPage voucherId="c-1" /></NotificationsProvider>);
    expect(await screen.findByText("Freight on returned cartons")).toBeInTheDocument();
  });

  it("says why a described line cannot be claimed", async () => {
    show();
    await pick(words.customer, /MUMTAZ/);
    fireEvent.click(screen.getByRole("button", { name: words.removeLine(1) }));
    fireEvent.click(screen.getByRole("button", { name: words.addDescription }));
    fireEvent.change(screen.getByLabelText(`${words.columns.description} 2`), { target: { value: "Freight" } });
    fireEvent.change(screen.getByLabelText(`${words.columns.amount} 2`), { target: { value: "abc" } });
    expect(screen.getByRole("alert")).toHaveTextContent(words.amountNotMoney);
    expect(screen.getByRole("button", { name: words.save })).toBeDisabled();
  });

  it("shows a loading state, then an error with Retry when the choices cannot be read", async () => {
    api.listClaimArticleSizes.mockResolvedValueOnce({ accepted: false, reason: "Not allowed here." });
    show();
    expect(await screen.findByText("Not allowed here.")).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /retry/i })); });
    expect(await screen.findByRole("combobox", { name: words.customer })).toBeInTheDocument();
  });
});
