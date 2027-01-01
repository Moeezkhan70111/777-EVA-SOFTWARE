import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { toIsoDate } from "../../utils/dates";
import { NotificationsProvider } from "../../state/NotificationsContext";
import { CashBillListPage } from "./CashBillListPage";

// CASH BILLS as the owner meets it (owner, 17 Dec 2026: "a history page where we can see all the cash bills made"):
// every bill, newest first, cancelled ones said so in words, the saved ones summed; a row opens the bill.

const text = copy.cashBillList;

const bill = (over: Record<string, unknown> = {}) => ({
  id: "b-2", billNumber: 2, code: "SHRMBILL-00002", status: "SAVED", businessDate: "2026-12-17", partyId: null, customerName: "Ali", customerPhone: "0300",
  bookNo: null, billLessPerPairPaisa: 2_000, totalCartons: 6, totalPairs: 36, grossPaisa: 1_980_000, lessPaisa: 72_000, netPaisa: 1_908_000,
  remarks: null, createdBy: "showroom", createdAt: "2026-12-17T08:00:00.000Z", cancelledBy: null, cancelledAt: null, cancelReason: null,
  editCount: 1, editedBy: "showroom", editedAt: "2026-12-17T09:00:00.000Z", lessPerPairLowPaisa: 1_500, lessPerPairHighPaisa: 2_000, lines: [], items: [],
  paidPaisa: 1_000_000, duePaisa: 908_000, unconfirmedPaisa: 0, paidState: "PART_PAID", paidMethods: ["CASH"], refundedPaisa: 0, letGoPaisa: 0, payments: [],
  ...over,
});

const SUMS = { bills: 1, pairs: 36, grossPaisa: 1_980_000, lessPaisa: 72_000, netPaisa: 1_908_000, receivedPaisa: 1_000_000, pendingPaisa: 0, duePaisa: 908_000, onAccountPaisa: 0 };
const page = (bills: unknown[], totals = SUMS) =>
  ({ accepted: true, page: { bills, total: bills.length, page: 1, pages: 1, totals, days: bills.length ? [{ date: "2026-12-17", ...totals }] : [] } });

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    listShowroomBills: vi.fn().mockResolvedValue(page([
      bill(),
      bill({ id: "b-1", billNumber: 1, code: "SHRMBILL-00001", status: "CANCELLED", customerName: null, customerPhone: null, cancelledBy: "showroom",
        cancelledAt: "2026-12-17T08:30:00.000Z", cancelReason: "wrong", editCount: 0, editedBy: null, editedAt: null, paidPaisa: 0, duePaisa: 0, paidState: "PAID" }),
    ])),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
});

describe("Showroom Cash Sales", () => {
  it("puts the cash taken first, groups the bills under their day with its total, says cancelled in words, and a row opens its bill", async () => {
    const onNavigate = vi.fn();
    render(<NotificationsProvider><CashBillListPage onNavigate={onNavigate} /></NotificationsProvider>);
    const table = await screen.findByRole("table", { name: text.tableLabel });
    expect(screen.getByTestId("cash-taken")).toHaveTextContent("Rs. 19,080");
    expect(screen.getByText(text.takenNote(1, 3))).toBeInTheDocument();
    // Account-book order (owner, 21 Dec 2026): the date heads the day, its bills follow, its total closes it.
    const [head, ...rest] = within(table).getAllByRole("row").slice(1);
    const day = rest.pop();
    const rows = rest;
    expect(head).toHaveTextContent(text.billCount(1));
    expect(within(day!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["3", "19,800", "− 720", "Rs. 19,080", "10,000", "9,080"]);
    expect(day).toHaveTextContent(text.dayTotalLabel);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Ali");
    expect(rows[0]).toHaveTextContent("SHRMBILL-00002 · 0300 · ✎ edited");
    expect(rows[0]).toHaveTextContent(text.edited);
    const cells = within(rows[0]!).getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent)).toEqual([expect.stringContaining("Ali"), "3", "19,800", "15–20", "− 720", "19,080", "10,000Cash", expect.stringContaining("9,080")]);
    expect(cells[7]).toHaveTextContent(copy.showroomPayment.states.PART_PAID);
    expect(rows[1]).toHaveTextContent(copy.showroomBill.walkIn);
    expect(rows[1]).toHaveTextContent(copy.showroomBill.statuses.CANCELLED);
    fireEvent.click(screen.getByRole("button", { name: text.openRow("SHRMBILL-00002") }));
    expect(onNavigate).toHaveBeenCalledWith("showroom-bill", "b-2");
  });

  it("asks the main process for the search and the dates", async () => {
    render(<NotificationsProvider><CashBillListPage onNavigate={vi.fn()} /></NotificationsProvider>);
    await screen.findByRole("table", { name: text.tableLabel });
    await act(async () => { fireEvent.change(screen.getByRole("searchbox", { name: new RegExp(text.searchLabel) }), { target: { value: "ali" } }); });
    // A quick range is one click (owner, 21 Dec 2026): This month runs from its 1st to today.
    const today = toIsoDate();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${copy.dateRange.label}: ${copy.dateRange.all}`) })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: copy.dateRange.thisMonth })); });
    await waitFor(() => expect(api.listShowroomBills).toHaveBeenLastCalledWith({ page: 1, pageSize: 25, search: "ali", from: `${today.slice(0, 8)}01`, to: today, due: false, unconfirmed: false, sale: "ALL" }));
    // On the 1st the month so far is today alone, and the button says so.
    expect(screen.getByRole("button", { name: new RegExp(`^${copy.dateRange.label}: (${copy.dateRange.thisMonth}|${copy.dateRange.today})`) })).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: text.dueOnly })); });
    await waitFor(() => expect(api.listShowroomBills).toHaveBeenLastCalledWith(expect.objectContaining({ due: true })));
    // All · Cash sales · Credit sales (owner, 21 Dec 2026): the main process does the choosing.
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name: text.saleKinds.CREDIT })); });
    await waitFor(() => expect(api.listShowroomBills).toHaveBeenLastCalledWith(expect.objectContaining({ sale: "CREDIT", page: 1, due: false })));
    // Credit sales take no money at the counter: the money checks are not offered.
    expect(screen.queryByRole("button", { name: text.dueOnly })).toBeNull();
  });

  it("on a factory computer reads the showroom's bills: no new bill, and a row opens the bill in a dialog to print", async () => {
    api.getShowroomBill = vi.fn().mockResolvedValue({ accepted: true, bill: bill({ lines: [{ id: "bl-1", lineNo: 1, productVariantId: "v-1", article: "SK6", size: "7/10",
      priceType: "NORMAL", cartons: 6, pairRatePaisa: 55_000, lessPerPairPaisa: 2_000, amountPaisa: 1_980_000, netPaisa: 1_908_000 }] }) });
    const onNavigate = vi.fn();
    render(<NotificationsProvider><CashBillListPage onNavigate={onNavigate} readOnly /></NotificationsProvider>);
    await screen.findByRole("table", { name: text.tableLabel });
    expect(screen.queryByRole("button", { name: text.newBill })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: text.openRow("SHRMBILL-00002") })); });
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("SHRMBILL-00002");
    expect(dialog).toHaveTextContent("SK6");
    expect(dialog).toHaveTextContent(copy.savedBill.quantities.title);
    expect(within(dialog).getByRole("button", { name: copy.billing.printVoucher })).toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("says there are no bills yet, and offers to make one", async () => {
    api.listShowroomBills.mockResolvedValue(page([], { bills: 0, pairs: 0, grossPaisa: 0, lessPaisa: 0, netPaisa: 0, receivedPaisa: 0, pendingPaisa: 0, duePaisa: 0, onAccountPaisa: 0 }));
    const onNavigate = vi.fn();
    render(<NotificationsProvider><CashBillListPage onNavigate={onNavigate} /></NotificationsProvider>);
    expect(await screen.findByText(text.emptyTitle)).toBeInTheDocument();
    const offers = screen.getAllByRole("button", { name: text.newBill });
    expect(offers).toHaveLength(2);
    fireEvent.click(offers[1]!);
    expect(onNavigate).toHaveBeenCalledWith("showroom-bill");
  });

  it("says when the bills could not be read, with a retry", async () => {
    api.listShowroomBills.mockResolvedValue({ accepted: false, reason: "Only the showroom's computer makes showroom bills." });
    render(<NotificationsProvider><CashBillListPage onNavigate={vi.fn()} /></NotificationsProvider>);
    expect(await screen.findByText("Only the showroom's computer makes showroom bills.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
  });
});

describe("Close day", () => {
  const close = copy.showroomDayClose;
  const day = {
    date: "2026-12-17", salesCashPaisa: 1_000_000, unconfirmedCount: 1, unconfirmedPaisa: 50_000, closing: null, reopened: [],
    methods: [
      { method: "CASH", receivedPaisa: 1_200_000, refundedPaisa: 200_000, netPaisa: 1_000_000 },
      { method: "BANK", receivedPaisa: 50_000, refundedPaisa: 0, netPaisa: 50_000 },
      { method: "CHEQUE", receivedPaisa: 0, refundedPaisa: 0, netPaisa: 0 },
      { method: "ONLINE", receivedPaisa: 0, refundedPaisa: 0, netPaisa: 0 },
      { method: "CARD", receivedPaisa: 0, refundedPaisa: 0, netPaisa: 0 },
    ],
  };

  it("shows the day's money by method, the cash expected, short or over in words as the count is typed, and closes the day", async () => {
    api.getShowroomDay = vi.fn().mockResolvedValue({ accepted: true, day });
    api.closeShowroomDay = vi.fn().mockResolvedValue({ accepted: true, closing: {
      id: "c-1", businessDate: "2026-12-17", openingCashPaisa: 50_000, salesCashPaisa: 1_000_000, expectedCashPaisa: 1_050_000, countedCashPaisa: 1_045_000,
      differencePaisa: -5_000, note: null, closedBy: "showroom", closedAt: "2026-12-17T15:00:00.000Z", reopenedBy: null, reopenedAt: null, reopenReason: null } });
    render(<NotificationsProvider><CashBillListPage onNavigate={vi.fn()} /></NotificationsProvider>);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${close.open}`) })); });
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("table", { name: close.methodsLabel });
    expect(dialog).toHaveTextContent(close.expected);
    expect(dialog).toHaveTextContent("Rs. 10,000");
    expect(dialog).toHaveTextContent(close.unconfirmed(1, "500.00"));
    fireEvent.change(within(dialog).getByLabelText(close.opening), { target: { value: "500" } });
    expect(dialog).toHaveTextContent("Rs. 10,500.00");
    fireEvent.change(within(dialog).getByLabelText(close.counted), { target: { value: "10450" } });
    expect(dialog).toHaveTextContent(close.short("50.00"));
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: close.save })); });
    expect(api.closeShowroomDay).toHaveBeenCalledWith({ businessDate: "2026-12-17", openingCashPaisa: 50_000, countedCashPaisa: 1_045_000, note: "" });
    expect(await within(dialog).findByText(new RegExp(close.closedBy("showroom", "").slice(0, 10)))).toBeInTheDocument();
  });
});
