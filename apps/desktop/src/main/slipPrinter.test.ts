import { describe, expect, it, vi } from "vitest";
import { createLabelPrinterLookup, createSlipPrinterLookup, findLabelPrinter, findSlipPrinter, slipPageSize } from "./slipPrinter";

describe("findSlipPrinter", () => {
  const OFFICE = [{ name: "Hewlett-Packard HP LaserJet Pro MFP M127fn" }, { name: "Microsoft Print to PDF" }];

  it("finds the Star by its model, however this computer names it", () => {
    expect(findSlipPrinter([...OFFICE, { name: "Star TSP800II (TSP847II)" }])).toBe("Star TSP800II (TSP847II)");
    expect(findSlipPrinter([{ name: "star tsp800ii cutter" }, ...OFFICE])).toBe("star tsp800ii cutter");
  });

  it("finds it however the dashes and spaces fall", () => {
    expect(findSlipPrinter([{ name: "Star TSP 800II" }])).toBe("Star TSP 800II");
    expect(findSlipPrinter([{ name: "TSP80001" }])).toBe("TSP80001");
  });

  it("never settles for another printer, the label printer included", () => {
    expect(findSlipPrinter([...OFFICE, { name: "TSC TTP-244 Pro" }])).toBeNull();
    expect(findSlipPrinter([])).toBeNull();
  });
});

describe("slipPageSize", () => {
  it("is the width of the roll, and as long as the slip plus the feed to the cutter", () => {
    // 1920 CSS pixels are 20 inches: 508 mm, and 8 mm of feed.
    expect(slipPageSize(1920)).toEqual({ width: 104000, height: 516000 });
  });

  it("stays taller than wide for a short slip, and stops at about a metre", () => {
    expect(slipPageSize(100).height).toBe(120000);
    expect(slipPageSize(100000).height).toBe(1000000);
  });
});

describe("createSlipPrinterLookup (owner, 23 Dec 2026: a slip came 4-5 s after the press)", () => {
  const STAR = { name: "Star TSP800II (TSP847II)" };

  it("asks Windows for the printers once, and remembers the slip printer", async () => {
    const list = vi.fn(async () => [{ name: "Microsoft Print to PDF" }, STAR]);
    const lookup = createSlipPrinterLookup();
    expect(await lookup.find(list)).toBe(STAR.name);
    expect(await lookup.find(list)).toBe(STAR.name);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("asks again after a failed print forgets it, and finds a printer renamed meanwhile", async () => {
    const list = vi.fn().mockResolvedValueOnce([STAR]).mockResolvedValueOnce([{ name: "Star TSP800II (Copy 1)" }]);
    const lookup = createSlipPrinterLookup();
    expect(await lookup.find(list)).toBe(STAR.name);
    lookup.forget();
    expect(await lookup.find(list)).toBe("Star TSP800II (Copy 1)");
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("never remembers having no slip printer: one installed later is found at the next press", async () => {
    const list = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([STAR]);
    const lookup = createSlipPrinterLookup();
    expect(await lookup.find(list)).toBeNull();
    expect(await lookup.find(list)).toBe(STAR.name);
  });
});

describe("findLabelPrinter (owner, 23 Dec 2026: labels on the TTP-244 Pro, slips on the TSP800)", () => {
  const STAR = { name: "Star TSP800II (TSP847II)" };

  it("finds the TSC by its model, with or without the dash", () => {
    expect(findLabelPrinter([STAR, { name: "TSC TTP-244 Pro" }])).toBe("TSC TTP-244 Pro");
    expect(findLabelPrinter([{ name: "TTP244 PRO (Copy 1)" }, STAR])).toBe("TTP244 PRO (Copy 1)");
  });

  it("never takes the slip printer or an office printer for it", () => {
    expect(findLabelPrinter([STAR, { name: "Microsoft Print to PDF" }])).toBeNull();
  });

  it("is looked up once and remembered, like the slip printer", async () => {
    const list = vi.fn(async () => [STAR, { name: "TSC TTP-244 Pro" }]);
    const lookup = createLabelPrinterLookup();
    expect(await lookup.find(list)).toBe("TSC TTP-244 Pro");
    expect(await lookup.find(list)).toBe("TSC TTP-244 Pro");
    expect(list).toHaveBeenCalledTimes(1);
  });
});
