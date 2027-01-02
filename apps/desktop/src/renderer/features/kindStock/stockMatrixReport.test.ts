import { describe, expect, it } from "vitest";
import { copy } from "../../config/copy";
import { stockReportFileName, stockReportHtml, type StockReportInput } from "./stockMatrixReport";

// The Carton Stock and Upper Stock PDFs (owner, 2 Dec 2026): one layout, every text from the data escaped (R9).

const text = copy.stockPdf;
const input = (over: Partial<StockReportInput> = {}): StockReportInput => ({
  title: "Carton Stock",
  shown: ["Series SKECHERS"],
  figures: [{ label: "Total (dozen)", value: "4.5", main: true }, { label: "Articles", value: "1" }],
  grandTotal: "4.5 dozen",
  unitNote: "All figures are in dozen.",
  articles: [{
    name: "SK6 <b>", total: "4.5 dozen", colours: ["BLACK", ""],
    rows: [{ label: "7/10", detail: "L", cells: ["1", "-"], total: "1" }],
    footer: { cells: ["1", "-"], total: "1" },
  }],
  logoDataUrl: null,
  printedAt: new Date("2026-12-02T12:10:00.000Z"),
  ...over,
});

describe("stock PDF", () => {
  it("lays out the title, what was shown, the figures and each article's table, escaping the data", () => {
    const html = stockReportHtml(input());
    expect(html).toContain(`<div class="sheet-title">Carton Stock</div>`);
    expect(html).toContain("Series SKECHERS");
    expect(html).toContain("SK6 &lt;b&gt;");
    expect(html).not.toContain("SK6 <b>");
    expect(html).toContain(`<th>${text.noColour}</th>`);
    expect(html).toContain("<small>L</small>");
    expect(html).toContain("<tfoot>");
    expect(html).toContain("All figures are in dozen.");
    expect(html).toContain(`<div class="grand">GRAND TOTAL: 4.5 dozen</div>`);
  });

  it("says when everything is shown, when nothing is in stock, and when the file holds only part", () => {
    const html = stockReportHtml(input({ shown: [], articles: [], partNote: text.partNote(2000, 2100) }));
    expect(html).toContain(text.everything);
    expect(html).toContain(text.empty);
    expect(html).toContain("The first 2,000 of 2,100 articles.");
  });

  it("names the file by when it was made, in Karachi, with no colon", () => {
    expect(stockReportFileName("Carton Stock", new Date("2026-12-02T12:10:00.000Z"))).toBe("Carton Stock 2026-12-02 5.10 PM");
  });
});
