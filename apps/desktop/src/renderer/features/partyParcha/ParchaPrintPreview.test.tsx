import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ParchaPrintPreview } from "./ParchaPrintPreview";
import { partySummary } from "./partySummary";

// The Party Parcha's print preview (owner, 15 Dec 2026): shown in the app, printed straight to the printer, never a
// print window.

const printDocumentDirect = vi.fn();
vi.mock("../../platform/print", () => ({
  A4_PAGE_SIZE: { widthIn: 8.27, heightIn: 11.69 },
  loadLogoDataUrl: () => Promise.resolve(""),
  printDocumentDirect: (...args: unknown[]) => printDocumentDirect(...args) as unknown,
}));

const input = { customerName: "Mama Chappal", fromDate: "2026-12-01", toDate: "2026-12-15", summary: partySummary([], [], 1_000, 1_000) };

describe("ParchaPrintPreview", () => {
  beforeEach(() => printDocumentDirect.mockReset());

  it("shows the page in the app, and Print sends it straight to the printer on A4 portrait", async () => {
    printDocumentDirect.mockResolvedValue({ printed: true });
    const onClose = vi.fn();
    const open = vi.spyOn(window, "open");
    render(<ParchaPrintPreview input={input} onClose={onClose} />);
    const sheet = await screen.findByTitle("The parcha as it will print");
    expect(sheet.getAttribute("srcdoc")).toContain("Mama Chappal");
    expect(sheet.getAttribute("sandbox")).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(printDocumentDirect).toHaveBeenCalledWith(expect.stringContaining("Party Parcha"), { widthIn: 8.27, heightIn: 11.69 });
    expect(open).not.toHaveBeenCalled();
  });

  it("says why when the printer refuses, and stays open", async () => {
    printDocumentDirect.mockResolvedValue({ printed: false, reason: "No printer is installed" });
    const onClose = vi.fn();
    render(<ParchaPrintPreview input={input} onClose={onClose} />);
    await screen.findByTitle("The parcha as it will print");
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not printed: No printer is installed");
    expect(onClose).not.toHaveBeenCalled();
  });
});
