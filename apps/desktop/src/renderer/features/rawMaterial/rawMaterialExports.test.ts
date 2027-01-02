import { describe, expect, it } from "vitest";
import type { RawMaterialMovementConfigRow } from "../../types/desktopApi";
import { toCsv } from "../../utils/exportFile";
import { buildReportHtml } from "../../utils/reportDocument";
import { parseDelimitedText } from "../../utils/importFile";
import { buildMaterialsSheet } from "./rawMaterialExports";
import { buildStoreStockHtml } from "./storeStockPrint";
import type { CategoryRow, InventoryItemRow } from "./rawMaterial";

// The two things worth pinning down about an export: it carries the figures the screen was
// showing, and a materials export can be edited and imported back without a conversion step.

const CATEGORIES: CategoryRow[] = [
  {
    id: "cat-1",
    name: "RUBBER UPPER",
    fields: [
      { id: "f1", field_key: "article", label: "ARTICLE", field_type: "TEXT" },
      { id: "f2", field_key: "color", label: "COLOR", field_type: "DROPDOWN" },
      { id: "f3", field_key: "unit", label: "UNIT", field_type: "UNIT" },
    ],
  },
];

const ITEMS: InventoryItemRow[] = [
  {
    id: "i1",
    item_code: "RM-000001",
    display_name: "RUBBER UPPER — SK6 — RED",
    category_name: "RUBBER UPPER",
    top_category_name: "RUBBER UPPER",
    sub_category_name: "",
    unit_code: "DZN",
    quantity_on_hand: 148,
    cost_price: 420,
    values: [
      { field_key: "article", label: "ARTICLE", text_value: "SK6", number_value: null },
      { field_key: "color", label: "COLOR", text_value: "RED", number_value: null },
    ],
  },
  {
    id: "i2",
    item_code: "RM-000002",
    display_name: "RAGZINE — BLACK",
    category_name: "RAGZINE",
    top_category_name: "RAGZINE",
    sub_category_name: "",
    unit_code: "MTR",
    quantity_on_hand: 0,
    cost_price: null,
    values: [],
  },
];

const CONFIG = new Map<string, RawMaterialMovementConfigRow>([
  [
    "i1",
    {
      itemId: "i1",
      itemCode: "RM-000001",
      displayName: "RUBBER UPPER — SK6 — RED",
      packName: "PACKET",
      packingQuantity: 2,
      packetsInStore: 30,
      packingUnitId: "u1",
      packingUnitCode: "DZN",
      stockUnitId: "u1",
      stockUnitCode: "DZN",
      packingConvertsToStock: true,
      packSizeInStockUnit: 2,
      defaultSectionId: "ws1",
      defaultSectionName: "PACKING",
      hops: [{ hopIndex: 1, sectionId: "ws1", sectionName: "PACKING" }],
    },
  ],
]);

describe("buildMaterialsSheet", () => {
  it("carries the master columns the import template uses, then the live figures", () => {
    const sheet = buildMaterialsSheet(ITEMS, CONFIG, CATEGORIES, []);

    expect(sheet.headers.slice(0, 7)).toEqual(["Category", "Sub-category", "ARTICLE", "COLOR", "Unit", "Cost price", "Item code"]);
    // A UNIT-typed attribute is the item's unit, not part of its identity, so it is not a column.
    expect(sheet.headers).not.toContain("UNIT");
    // 148 dozen on the shelf in 30 labelled packets — counted, since packets hold different amounts.
    expect(sheet.rows[0]).toEqual(["RUBBER UPPER", "", "SK6", "RED", "DZN", 420, "RM-000001", 30, "148"]);
  });

  it("carries no setup flag: there is nothing left to set up on a material", () => {
    const sheet = buildMaterialsSheet(ITEMS, CONFIG, CATEGORIES, []);
    expect(sheet.headers).not.toContain("Ready to issue");
    // The last column is the live balance, not a flag.
    expect(sheet.rows[0].at(-1)).toBe("148");
  });

  it("records the filters the export was taken under", () => {
    const sheet = buildMaterialsSheet(ITEMS, CONFIG, CATEGORIES, ["Category: RUBBER UPPER"]);
    expect(sheet.preamble).toContain("Category: RUBBER UPPER");
  });

  it("can be read back by the importer — the round trip an operator will actually do", () => {
    const csv = toCsv(buildMaterialsSheet(ITEMS, CONFIG, CATEGORIES, ["Category: RUBBER UPPER"]));
    const parsed = parseDelimitedText(csv);

    expect(parsed.headers).toContain("ARTICLE");
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({ Category: "RUBBER UPPER", ARTICLE: "SK6", COLOR: "RED", Unit: "DZN" });
  });
});

describe("buildStoreStockHtml (the store PDFs' look, 2 Jan 2027)", () => {
  const html = (filters: Array<{ label: string; value: string }> = []) =>
    buildStoreStockHtml({ items: ITEMS, configByItem: CONFIG, filters, totalsByUnit: [{ unitCode: "DZN", quantity: 148 }], logoDataUrl: "", takenAt: new Date("2027-01-02T08:00:00Z") });

  it("is a table per category under its navy bar: material, packets, quantity, unit; no cost", () => {
    const page = html();
    expect(page).toContain(`<div class="bar">RUBBER UPPER</div>`);
    expect(page).toContain("<th>PACKETS</th><th>QUANTITY</th><th>UNIT</th>");
    expect(page).not.toContain("420");
    expect(page).toContain(`<td class="name">SK6 — RED</td><td>30 PACKETS</td><td>148</td><td>DZN</td>`);
  });

  it("still lists a material with no packets, a dash in its packets", () => {
    expect(html().match(/<td class="name">/g)).toHaveLength(2);
    expect(html()).toContain(`<td class="blank">—</td>`);
  });

  it("ends with the data layer's grand total, and names the filters it was taken under", () => {
    const page = html([{ label: "Category", value: "RUBBER UPPER" }]);
    expect(page).toContain(`<div class="grand">GRAND TOTAL: 148 DZN</div>`);
    expect(page).toContain("Shown: Category: RUBBER UPPER · 2 materials");
  });
});

describe("buildReportHtml", () => {
  it("escapes material names rather than letting them become markup", () => {
    const html = buildReportHtml(
      {
        title: "Raw Material Stock Report",
        columns: [{ label: "Material" }],
        rows: [['<script>alert("x")</script>']],
      },
      ""
    );

    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });

  it("says so on the page when nothing matched, instead of printing an empty table", () => {
    const html = buildReportHtml(
      { title: "Raw Material Stock Report", columns: [{ label: "Material" }], rows: [], emptyMessage: "No raw materials matched these filters." },
      ""
    );

    expect(html).toContain("No raw materials matched these filters.");
    expect(html).not.toContain("<tbody>");
  });
});
