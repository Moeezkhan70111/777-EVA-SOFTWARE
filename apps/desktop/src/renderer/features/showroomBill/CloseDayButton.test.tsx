import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { CloseDayButton } from "./CloseDayButton";

// Close day says where today stands (owner, 21 Dec 2026): open with the cash in today, or closed with the count.

const text = copy.showroomDayClose.button;
const OPEN_DAY = { date: "2026-12-21", methods: [{ method: "CASH", receivedPaisa: 1_000_000, refundedPaisa: 0, netPaisa: 1_000_000 }], salesCashPaisa: 1_000_000, unconfirmedCount: 0, unconfirmedPaisa: 0, closing: null, reopened: [] };
const CLOSING = { id: "c-1", businessDate: "2026-12-21", openingCashPaisa: 50_000, salesCashPaisa: 1_000_000, expectedCashPaisa: 1_050_000, countedCashPaisa: 1_045_000,
  differencePaisa: -5_000, note: null, closedBy: "showroom", closedAt: "2026-12-21T15:00:00.000Z", reopenedBy: null, reopenedAt: null, reopenReason: null };

const showWith = (day: object) => {
  const api = { getShowroomDay: vi.fn().mockResolvedValue({ accepted: true, day }) };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
  render(<CloseDayButton readOnly={false} refreshKey={0} onOpen={vi.fn()} />);
};

describe("Close day button", () => {
  it("open: Close day, and the cash today brought in", async () => {
    showWith(OPEN_DAY);
    expect(await screen.findByRole("button", { name: `${text.close} ${text.cashToday("Rs. 10,000")}` })).toBeInTheDocument();
  });

  it("closed: Day closed, what was counted, and short in words", async () => {
    showWith({ ...OPEN_DAY, closing: CLOSING });
    expect(await screen.findByRole("button", { name: `${text.closed} ${text.counted("Rs. 10,450")} · ${text.short("Rs. 50")}` })).toBeInTheDocument();
  });
});
