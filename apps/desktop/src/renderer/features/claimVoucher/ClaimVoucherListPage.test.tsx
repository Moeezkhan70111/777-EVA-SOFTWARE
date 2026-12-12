import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { ClaimVoucherListPage } from "./ClaimVoucherListPage";
import { claimListOf } from "./useClaimVoucherList";

// Claim Vouchers (owner, 9 Dec 2026: "add claim vouchers page to see all the vouchers"): every claim, newest first, a row
// opening the claim, a search the main process answers, and all four states (R12).

const text = copy.claimVoucherList;
const ROWS = [
  { id: "c-2", voucherNumber: 42, voucherDate: "2026-12-09", remarks: "", customers: ["ALI SHOES LAHORE", "MUMTAZ CHAPPAL KARACHI"], lineCount: 2, totalPaisa: 129_000 },
  { id: "c-1", voucherNumber: 41, voucherDate: "2026-11-28", remarks: "torn straps", customers: ["MUMTAZ CHAPPAL KARACHI"], lineCount: 1, totalPaisa: 104_000 },
];
const page = (rows = ROWS, total = rows.length) => ({ accepted: true, value: { rows, total, totalPaisa: rows.reduce((sum, row) => sum + row.totalPaisa, 0), page: 1, pageSize: 25 } });

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = { listClaimVouchers: vi.fn(async () => page()), onDataChanged: vi.fn(() => () => undefined) };
  Object.defineProperty(window, "desktop", { value: { versions: {}, api }, configurable: true });
});

const show = async (onNavigate = vi.fn()) => {
  await act(async () => { render(<ClaimVoucherListPage onNavigate={onNavigate} />); });
  return onNavigate;
};

describe("Claim Vouchers", () => {
  it("lists every claim with its customers and total, and a row opens the claim", async () => {
    const onNavigate = await show();
    const table = screen.getByRole("table", { name: text.tableLabel });
    expect(within(table).getByText("ALI SHOES LAHORE, MUMTAZ CHAPPAL KARACHI")).toBeInTheDocument();
    expect(within(table).getByText("1,290")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("2 claims · Rs. 2,330 claimed");
    fireEvent.click(within(table).getByRole("button", { name: text.openRow(41) }));
    expect(onNavigate).toHaveBeenCalledWith("claim-voucher", "c-1");
    fireEvent.click(screen.getByRole("button", { name: text.newClaim }));
    expect(onNavigate).toHaveBeenLastCalledWith("claim-voucher");
  });

  it("asks the main process again as the search is typed", async () => {
    await show();
    api.listClaimVouchers.mockResolvedValue(page([ROWS[1]!]));
    await act(async () => { fireEvent.change(screen.getByRole("searchbox", { name: /Search claims/ }), { target: { value: "torn" } }); });
    expect(api.listClaimVouchers).toHaveBeenLastCalledWith({ search: "torn", page: 1, pageSize: 25 });
    expect(screen.queryByText("ALI SHOES LAHORE, MUMTAZ CHAPPAL KARACHI")).toBeNull();
  });

  it("explains an empty book, and a search that matches nothing", async () => {
    api.listClaimVouchers.mockResolvedValue(page([]));
    await show();
    expect(screen.getByText(text.emptyTitle)).toBeInTheDocument();
    await act(async () => { fireEvent.change(screen.getByRole("searchbox", { name: /Search claims/ }), { target: { value: "nobody" } }); });
    expect(screen.getByText(text.noMatchTitle)).toBeInTheDocument();
  });

  it("says when the claims could not be read, and reads them again on Retry", async () => {
    api.listClaimVouchers.mockResolvedValueOnce({ accepted: false, reason: "Your account does not have access to vouchers." });
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("Your account does not have access to vouchers.");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /retry/i })); });
    expect(screen.getByRole("table", { name: text.tableLabel })).toBeInTheDocument();
  });

  it("never shows a reply it cannot read whole", () => {
    expect(claimListOf({ accepted: true, value: { rows: [{ id: "x" }], total: 1, totalPaisa: 0, page: 1, pageSize: 25 } }).ok).toBe(false);
    expect(claimListOf(null).ok).toBe(false);
    expect(claimListOf(page()).ok).toBe(true);
  });
});
