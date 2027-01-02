import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RAW_MATERIAL_KIND } from "@erp/domain";
import { KindStockPage } from "./KindStockPage";
import { quantityLabel } from "./kindStock";

// Dana Stock (owner, 17 Dec 2026): the store drawn as the Dana Stock Sheet, its four states, a reply checked before it
// is believed (R12, R25), and one Print button that opens the in-app preview and prints A4 straight to the printer.

const listKindStockSheet = vi.fn();
const printDocumentDirect = vi.fn();
const api = { listKindStockSheet };
vi.mock("../../hooks/useDesktopApi", () => ({ useDesktopApi: () => api }));
vi.mock("../../platform/print", () => ({
  A4_PAGE_SIZE: { widthIn: 8.27, heightIn: 11.69 },
  loadLogoDataUrl: async () => "",
  urduFontFaceCss: () => "",
  printDocumentDirect: (...args: unknown[]) => printDocumentDirect(...args) as unknown,
}));

const sheetRow = (overrides: Record<string, unknown>) => ({ id: "d", path: ["EVA"], colour: "BLACK", colourUrdu: "", article: "VOTS", size: "", quantity: 40, unitCode: "BAG", ...overrides });

const reply = (rows: unknown[] = [
  sheetRow({ id: "1" }),
  sheetRow({ id: "2", path: ["EVR"], colour: "RED", quantity: 12 }),
  sheetRow({ id: "3", article: "FAST", colour: "SKIN", quantity: 0 }),
]) => ({ accepted: true, kind: "DANA", rows });

afterEach(() => {
  listKindStockSheet.mockReset();
  printDocumentDirect.mockReset();
});

describe("KindStockPage (Dana Stock)", () => {
  it("draws the sheet: a heading per article, its kinds as tables, each table's total, and the grand total", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);

    const vots = await screen.findByRole("region", { name: "VOTS" });
    expect(listKindStockSheet).toHaveBeenCalledWith("DANA");
    expect(screen.getByRole("region", { name: "Dana Stock" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "FAST" })).toBeInTheDocument();
    const table = within(vots).getByRole("table", { name: "VOTS" });
    expect(within(table).getAllByRole("columnheader").map((head) => head.textContent)).toEqual(["COLOUR", "EVA", "EVR"]);
    expect(within(table).getByRole("row", { name: /TABLE TOTAL\s*40 BAG\s*12 BAG/ })).toBeInTheDocument();
    expect(screen.getByText("GRAND TOTAL: 52 BAG", { selector: ".dss-grand" })).toBeInTheDocument();
    expect(screen.getByText("52 BAG", { selector: ".kpi-value" })).toBeInTheDocument();
  });

  it("shows a card per kind beside the total, for the whole store whatever the filter", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    await screen.findByRole("region", { name: "VOTS" });
    const cards = () => Array.from(document.querySelectorAll(".kpi-card")).map((card) => card.textContent);
    expect(cards()).toEqual(["In store52 BAG3 materials", "EVA40 BAG2 materials", "EVR12 BAG1 material"]);

    await userEvent.click(screen.getByRole("combobox", { name: "Filter by article" }));
    await userEvent.click(screen.getByRole("option", { name: /^FAST/ }));
    expect(cards()).toEqual(["In store52 BAG3 materials", "EVA40 BAG2 materials", "EVR12 BAG1 material"]);
  });

  it("filters the sheet by article, offering every article with its kinds and total", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    await screen.findByRole("region", { name: "VOTS" });

    await userEvent.click(screen.getByRole("combobox", { name: "Filter by article" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["All articles52EVA · EVR", "FAST0EVA", "VOTS52EVA · EVR"]);
    await userEvent.click(screen.getByRole("option", { name: /^VOTS/ }));
    expect(screen.getByRole("region", { name: "VOTS" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "FAST" })).not.toBeInTheDocument();
    expect(screen.getByText("GRAND TOTAL: 52 BAG", { selector: ".dss-grand" })).toBeInTheDocument();
  });

  it("says Empty in words for a colour with nothing in store, not only a blank", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    const fast = await screen.findByRole("table", { name: "FAST" });
    expect(within(fast).getAllByText("Empty")[0]).toHaveClass("sr-only");
  });

  it("shows the sheet's outline first, and says so when the store has none", async () => {
    let answer: (value: unknown) => void = () => undefined;
    listKindStockSheet.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    expect(screen.getByRole("status").closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");

    answer(reply([]));
    expect(await screen.findByText("No dana in the store yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
  });

  it("shows a refusal or a malformed reply as a failure with a retry, not as an empty store", async () => {
    listKindStockSheet.mockResolvedValueOnce({ accepted: false, reason: "You do not have permission to perform this action." });
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    expect(await screen.findByText("You do not have permission to perform this action.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    listKindStockSheet.mockResolvedValueOnce({ accepted: true, rows: [{ id: 1 }] });
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("The stock figures could not be read. Try again.")).toBeInTheDocument();

    listKindStockSheet.mockResolvedValue(reply());
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("region", { name: "VOTS" })).toBeInTheDocument();
  });

  it("searches the sheet: only matching articles and colours stay, and says when nothing matches", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    await screen.findByRole("region", { name: "VOTS" });

    await userEvent.type(screen.getByRole("searchbox"), "fast");
    expect(screen.queryByRole("region", { name: "VOTS" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "FAST" })).toBeInTheDocument();

    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "pink");
    expect(screen.getByText("Nothing matches that search")).toBeInTheDocument();
  });

  it("Print opens the preview of the whole store, read again, and prints it on A4 straight to the printer", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    printDocumentDirect.mockResolvedValue({ printed: true });
    const open = vi.spyOn(window, "open");
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    await screen.findByRole("region", { name: "VOTS" });
    await userEvent.type(screen.getByRole("searchbox"), "fast");

    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    const sheet = await screen.findByTitle("The Dana Stock Sheet as it will print");
    expect(listKindStockSheet).toHaveBeenCalledTimes(2);
    expect(sheet.getAttribute("srcdoc")).toContain("DANA STOCK SHEET");
    expect(sheet.getAttribute("srcdoc")).toContain(">VOTS<");
    expect(sheet.getAttribute("sandbox")).toBe("");

    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Print" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(printDocumentDirect).toHaveBeenCalledWith(expect.stringContaining("DANA STOCK SHEET"), { widthIn: 8.27, heightIn: 11.69 });
    expect(open).not.toHaveBeenCalled();
  });

  it("says why when the printer refuses, and keeps the preview open", async () => {
    listKindStockSheet.mockResolvedValue(reply());
    printDocumentDirect.mockResolvedValue({ printed: false, reason: "No printer is installed" });
    render(<KindStockPage kind={RAW_MATERIAL_KIND.DANA} />);
    await screen.findByRole("region", { name: "VOTS" });
    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    await screen.findByTitle("The Dana Stock Sheet as it will print");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Print" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not printed: No printer is installed");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("quantityLabel", () => {
  it("keeps the unit, and drops a trailing nothing", () => {
    expect(quantityLabel(1200.5, "KG")).toBe("1,200.5 KG");
    expect(quantityLabel(0, "")).toBe("0");
  });
});
