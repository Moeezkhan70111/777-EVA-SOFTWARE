import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";
import type { GatepassDispatchDay } from "../../types/desktopApi";
import { GatepassDispatchPage } from "./GatepassDispatchPage";
import { groupsOf, searchDay, shiftDay } from "./dispatchDay";

// Owner, 30 Nov 2026: "make a page where I can see daily dispatch done through gatepasses".

const words = copy.gatepassDispatch;
const DAY: GatepassDispatchDay = {
  date: "2026-11-30",
  gatepasses: [
    { id: "g1", gatepassNumber: 41, status: "CREATED", partyName: "MAMA CHAPPAL", city: "Karachi", cartons: 24, articles: ["SK6"], billNumber: null },
    { id: "g2", gatepassNumber: 42, status: "BILLED", partyName: "ALI TRADERS", city: "Lahore", cartons: 6, articles: ["SK6", "SK12"], billNumber: "200004" },
  ],
  transfers: [],
  lines: [
    { article: "SK6", size: "7/10", color: "BLACK", cartons: 26 },
    { article: "SK6", size: "7/10", color: "NAVY", cartons: 4 },
  ],
};

const show = (day: GatepassDispatchDay = DAY) => {
  const api = { getGatepassDispatchDay: vi.fn(async (date: string) => ({ accepted: true, value: { ...day, date } })) };
  Object.defineProperty(window, "desktop", { value: { versions: {}, api }, configurable: true });
  const onOpen = vi.fn();
  render(<NotificationsProvider><GatepassDispatchPage token="t" onOpenGatepass={onOpen} /></NotificationsProvider>);
  return { api, onOpen };
};

describe("Gatepass Dispatch", () => {
  it("shows the day's dozens, gatepasses, parties and bills, and each gatepass opens", async () => {
    const { onOpen } = show();
    expect(await screen.findByTestId("gd-dispatched")).toHaveTextContent("15");
    expect(screen.getByText(words.billedOf(1, 2))).toBeInTheDocument();
    const table = screen.getByRole("region", { name: words.gatepassesTitle });
    expect(within(table).getByText(`✓ ${words.billed("200004")}`)).toBeInTheDocument();
    expect(within(table).getByText(words.notBilled)).toBeInTheDocument();
    fireEvent.click(within(table).getByRole("button", { name: words.openGatepass("GP-000041") }));
    expect(onOpen).toHaveBeenCalledWith("g1");
    expect(within(screen.getByRole("region", { name: words.articlesTitle })).getByText("BLACK")).toBeInTheDocument();
  });

  it("steps to the day before, and says so when a day had no gatepass", async () => {
    const { api } = show({ date: "", gatepasses: [], transfers: [], lines: [] });
    expect(await screen.findByText(/No gatepass on/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: words.previousDay })); });
    const asked = api.getGatepassDispatchDay.mock.calls.map((call) => call[0]);
    expect(asked[asked.length - 1]).toBe(shiftDay(asked[0] as string, -1));
  });
});

describe("Gatepass Dispatch search (owner, 21 Dec 2026)", () => {
  it("narrows the gatepasses as you type, Ctrl+F goes to the search, and says so when nothing matches", async () => {
    show();
    await screen.findByTestId("gd-dispatched");
    const box = screen.getByRole("searchbox", { name: words.searchLabel });
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(box).toHaveFocus();

    fireEvent.change(box, { target: { value: "ali" } });
    const table = screen.getByRole("region", { name: words.gatepassesTitle });
    expect(within(table).queryByText("MAMA CHAPPAL")).not.toBeInTheDocument();
    expect(within(table).getByText("ALI TRADERS")).toBeInTheDocument();
    expect(within(table).getByTestId("gd-total")).toHaveTextContent("3");
    expect(screen.getByTestId("gd-dispatched")).toHaveTextContent("15");

    fireEvent.change(box, { target: { value: "nobody" } });
    expect(screen.getByText(words.noMatchTitle("nobody"))).toBeInTheDocument();
  });

  it("matches a gatepass by its number and an article line by its colour", () => {
    expect(searchDay(DAY, "41").gatepasses.map((g) => g.id)).toEqual(["g1"]);
    expect(searchDay(DAY, "navy").lines.map((l) => l.color)).toEqual(["NAVY"]);
    expect(searchDay(DAY, "  ")).toBe(DAY);
  });
});

describe("Gatepass Dispatch with cartons sent to the showroom (owner, 1 Jan 2027)", () => {
  const WITH_TRANSFERS: GatepassDispatchDay = {
    ...DAY,
    transfers: [
      { id: "t1", transferNumber: 2, cartons: 10, articles: ["SK6"], received: true },
      { id: "t2", transferNumber: 3, cartons: 4, articles: ["SK12"], received: false },
    ],
  };

  it("lists them in their own table, in dozens, received or in transit in words, and counts them in what left", async () => {
    show(WITH_TRANSFERS);
    // 24 + 6 gatepass cartons and 10 + 4 to the showroom: 44 cartons, 22 dozen.
    expect(await screen.findByTestId("gd-dispatched")).toHaveTextContent("22");
    const table = screen.getByRole("region", { name: words.transfersTitle });
    expect(within(table).getByText("ST-000002")).toBeInTheDocument();
    expect(within(table).getByText(`✓ ${words.received}`)).toBeInTheDocument();
    expect(within(table).getByText(words.inTransit)).toBeInTheDocument();
    expect(within(table).getByTestId("gd-transfer-total")).toHaveTextContent("7");
    expect(within(screen.getByRole("region", { name: words.gatepassesTitle })).getByTestId("gd-total")).toHaveTextContent("15");
  });

  it("shows a day with only a transfer, not the empty day, and finds a transfer by its number", async () => {
    show({ date: "", gatepasses: [], transfers: WITH_TRANSFERS.transfers, lines: [] });
    expect(await screen.findByRole("region", { name: words.transfersTitle })).toBeInTheDocument();
    expect(screen.queryByText(/No gatepass on/)).not.toBeInTheDocument();
    expect(searchDay(WITH_TRANSFERS, "ST-000003").transfers.map((t) => t.id)).toEqual(["t2"]);
  });
});

describe("dispatch day shaping", () => {
  it("groups lines by article and size, colours under each, and steps days across months", () => {
    expect(groupsOf(DAY.lines)).toEqual([{ article: "SK6", size: "7/10", colors: [{ color: "BLACK", quantity: 26 }, { color: "NAVY", quantity: 4 }], total: 30 }]);
    expect(shiftDay("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });
});
