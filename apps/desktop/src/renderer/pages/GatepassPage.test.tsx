import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatepassPage } from "./GatepassPage";
import { copy } from "../config/copy";
import { REQUEST_STORAGE_KEY } from "../hooks/useRequestId";
import { NotificationsProvider } from "../state/NotificationsContext";
import { NotificationCenter } from "../components/layout/NotificationCenter";
import { SessionProvider } from "../features/auth/SessionContext";
import type { AuthUser, CreateGatepassResult, Gatepass, GatepassStockRow, Party } from "../types/desktopApi";

// The page is driven exactly as a clerk writes the Gatepass: pick the party, add an
// article, type cartons against each colour, create, print. The fake backend answers like
// the real CreateGatepassUseCase does — including refusing a document when the store
// changed — so the page is tested against real outcomes, not canned strings.

const PARTIES: Party[] = [
  { id: "p-abc", partyCode: "P-0001", partyName: "ABC TRADERS", partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE", createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "p-xyz", partyCode: "P-0002", partyName: "XYZ TRADERS", partyType: "CUSTOMER", city: "Karachi", status: "ACTIVE", createdAt: "2026-01-01T00:00:00.000Z" },
];

// The whole store: SK6 in two sizes and three colours, SK12 in one size, one colour.
// Deliberately out of order, so the draft's own ordering is what is asserted. Nothing is
// reserved yet, so Reflected Stock equals Current Stock; the reservation tests set their own.
const GROUPS: Record<string, string> = { SK6: "EVR GENTS", SK12: "PVC LADIES" };
const stockRow = (productVariantId: string, article: string, color: string, size: string, storeQuantity: number, reservedQuantity = 0): GatepassStockRow => ({
  productVariantId,
  article,
  color,
  size,
  groupName: GROUPS[article] ?? null,
  storeQuantity,
  reservedQuantity,
  reflectedQuantity: storeQuantity - reservedQuantity,
});
const STOCK: GatepassStockRow[] = [
  stockRow("v-sk12-black-46", "SK12", "BLACK", "4/6", 40),
  stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 120),
  stockRow("v-sk6-red-46", "SK6", "RED", "4/6", 50),
  stockRow("v-sk6-blue-710", "SK6", "BLUE", "7/10", 80),
  stockRow("v-sk6-navy-46", "SK6", "NAVY", "4/6", 15),
];

const SK6_IMAGE = "data:image/png;base64,c2s2";

/** A stored document as the backend returns it, numbered in creation order. */
const makeDocument = (gatepassNumber: number, input: any, stock: GatepassStockRow[], status: Gatepass["status"] = "CREATED"): Gatepass => {
  const lines = input.lines.map((l: any, idx: number) => {
    const row = stock.find((r) => r.productVariantId === l.productVariantId)!;
    return { id: `l-${gatepassNumber}-${idx}`, lineNo: idx + 1, productVariantId: l.productVariantId, article: row.article, color: row.color, size: row.size, groupName: row.groupName, quantity: l.quantity, storeQuantityAtCreation: row.storeQuantity, dispatchedFromStoreQuantity: 0, issuedDirectlyQuantity: 0, outstandingQuantity: l.quantity };
  });
  const party = PARTIES.find((p) => p.id === input.partyId)!;
  return {
    id: `gp-${gatepassNumber}`, code: `GP-${String(gatepassNumber).padStart(6, "0")}`, gatepassNumber, partyId: party.id, partyName: party.partyName, partyCode: party.partyCode, partyCity: party.city ?? null,
    gatepassDate: "2026-09-16", status, bookNumber: input.bookNumber ?? null, biltyNumber: input.biltyNumber ?? null, transportVia: input.transportVia ?? null, remarks: input.remarks ?? null,
    totalQuantity: lines.reduce((s: number, l: any) => s + l.quantity, 0), dispatchedFromStoreQuantity: 0, issuedDirectlyQuantity: 0, outstandingQuantity: lines.reduce((s: number, l: any) => s + l.quantity, 0), lineCount: lines.length,
    createdBy: "clerk", createdAt: "2026-09-16T10:00:00.000Z", updatedAt: "2026-09-16T10:00:00.000Z",
    cancelledAt: status === "CANCELLED" ? "2026-09-17T08:00:00.000Z" : null, cancelledBy: status === "CANCELLED" ? "owner" : null, cancelReason: status === "CANCELLED" ? "Wrong party" : null, revisionNo: 1, editedAt: null, editedBy: null, deletedAt: null, deletedBy: null, deleteReason: null, versions: [], lines,
  };
};

function createFakeBackend(opts: { stock?: GatepassStockRow[]; createResult?: (input: any) => CreateGatepassResult; existing?: Gatepass[] } = {}) {
  let stock = opts.stock ?? STOCK;
  const created: any[] = [];
  /** Every stored document by number — what previous / next / load walk through. */
  const documents = new Map<number, Gatepass>((opts.existing ?? []).map((d) => [d.gatepassNumber, d]));
  const latestNumber = () => Math.max(0, ...documents.keys());

  const createGatepass = vi.fn(async (input: any, _opts?: { token?: string }): Promise<CreateGatepassResult> => {
    if (opts.createResult) return opts.createResult(input);
    created.push(input);
    const document = makeDocument(latestNumber() + 1, input, stock);
    documents.set(document.gatepassNumber, document);
    return { accepted: true, outcome: "CREATED", gatepassId: document.id, gatepassNumber: document.gatepassNumber, code: document.code, totalQuantity: document.totalQuantity, createdAt: document.createdAt };
  });

  const api = {
    listParties: vi.fn(async () => ({ rows: PARTIES, total: PARTIES.length, page: 1, pageSize: 1000 })),
    listGatepassStoreStock: vi.fn(async () => ({ accepted: true, rows: stock.map((r) => ({ ...r })) })),
    getCurrentPartyBalance: vi.fn(async (partyId: string) => (partyId === "p-abc" ? 185000 : -2500)),
    // This computer holds Accounts, so balances show (features/parties/ledgerVisibility.ts).
    getHeldLeases: vi.fn(async () => ["ACCOUNTS"]),
    getProductImage: vi.fn(async (article: string) => (article === "SK6" ? SK6_IMAGE : null)),
    createGatepass,
    // An edit replaces the stored document's lines under the same number, at the next revision (local migration 118).
    editGatepass: vi.fn(async (input: any) => {
      const current = [...documents.values()].find((d) => d.id === input.gatepassId)!;
      const next = { ...makeDocument(current.gatepassNumber, { ...input, partyId: input.partyId }, stock, current.status), id: current.id, revisionNo: current.revisionNo + 1 };
      documents.set(current.gatepassNumber, next);
      return { accepted: true, outcome: "EDITED", gatepassId: current.id, code: current.code, revisionNo: next.revisionNo, totalQuantity: next.totalQuantity };
    }),
    // Was the press of Create a previous session never heard back from recorded? Nothing left over by default.
    findGatepassByRequest: vi.fn(async (_requestId: string) => ({ accepted: true, saved: null as { id: string; label: string } | null })),
    getGatepass: vi.fn(async (id: string): Promise<Gatepass | null> => [...documents.values()].find((d) => d.id === id) ?? null),
    getGatepassByNumber: vi.fn(async (gatepassNumber: number): Promise<Gatepass | null> => documents.get(gatepassNumber) ?? null),
    // Newest first, like the real list — the first row carries the highest number.
    listGatepasses: vi.fn(async (query: { page?: number; pageSize?: number }) => {
      const rows = [...documents.values()].sort((a, b) => b.gatepassNumber - a.gatepassNumber).slice(0, query.pageSize ?? 25);
      return { rows, total: documents.size, page: 1, pageSize: query.pageSize ?? 25 };
    }),
  };

  Object.defineProperty(window, "desktop", {
    value: { versions: { node: "22", chrome: "128", electron: "43" }, api },
    configurable: true,
  });

  return { api, created, setStock: (next: GatepassStockRow[]) => { stock = next; } };
}

const renderPage = (onNavigate = vi.fn(), onMakeBill?: (gatepassId: string) => void, canEdit = false) => {
  const utils = render(
    <NotificationsProvider>
      <GatepassPage token="token-1" username="clerk" onNavigate={onNavigate} onMakeBill={onMakeBill} canEdit={canEdit} />
      <NotificationCenter />
    </NotificationsProvider>
  );
  return { ...utils, onNavigate };
};

/** Opens the party select, types, and picks the first match. */
const chooseParty = async (text: string) => {
  const input = screen.getByLabelText("Party") as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
  });
  const container = input.closest(".gp-select") as HTMLElement;
  const listbox = await within(container).findByRole("listbox");
  const option = within(listbox).getAllByRole("option")[0];
  await act(async () => {
    fireEvent.mouseDown(option);
  });
};

/**
 * Clicks "+ Add Article" once the store has loaded (it is disabled until then), types the article, and picks it. The
 * picker lists articles, not article + size (owner, 25 Nov 2026): "sk6 7/10" adds SK6 with every size.
 */
const addArticle = async (text: string) => {
  const article = text.split(" ")[0] ?? text;
  await waitFor(() => expect(screen.getByTestId("gatepass-add-article")).toBeEnabled());
  await act(async () => {
    fireEvent.click(screen.getByTestId("gatepass-add-article"));
  });
  const picker = await screen.findByTestId("gatepass-article-picker");
  const input = within(picker).getByLabelText("Search article");
  await act(async () => {
    fireEvent.change(input, { target: { value: article } });
  });
  const option = within(await within(picker).findByRole("listbox")).getAllByRole("option")[0];
  await act(async () => {
    fireEvent.mouseDown(option);
  });
};

/** The accessible name of a quantity box: the product in full, group included. */
const productName = (article: string, color: string, size: string) => [article, GROUPS[article], color, size].filter(Boolean).join(" ");
const qty = (article: string, color: string, size: string) => screen.getByLabelText(`Quantity for ${productName(article, color, size)}`) as HTMLInputElement;

const typeQty = async (article: string, color: string, size: string, value: string) => {
  const input = qty(article, color, size);
  await act(async () => {
    fireEvent.change(input, { target: { value } });
  });
  return input;
};

const card = (key: string) => screen.getByTestId(`gatepass-article-${key}`);
const isExpanded = (key: string) => within(card(key)).getByRole("button", { expanded: true }) !== null;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GatepassPage", () => {
  it("opens on the party with the store loaded, nothing added and Create disabled", async () => {
    const { api } = createFakeBackend();
    renderPage();

    await screen.findByTestId("gatepass-articles-section");
    await waitFor(() => expect(api.listGatepassStoreStock).toHaveBeenCalledWith({ token: "token-1" }));
    expect(await screen.findByText("No articles added")).toBeInTheDocument();
    expect(screen.getByText("Add an article to see every size and color with its current stock, and enter the Gatepass quantity.")).toBeInTheDocument();
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("0");
    expect(screen.getByTestId("gatepass-summary-counts")).toHaveTextContent("0 Articles · 0 Colors");
    expect(screen.getByTestId("gatepass-summary-party")).toHaveTextContent("No party selected");
    expect(screen.getByTestId("gatepass-create")).toBeDisabled();
    expect(screen.getByTestId("gatepass-blocker")).toHaveTextContent("Select a party first.");
  });

  it("shows a clear empty state when the store holds nothing", async () => {
    createFakeBackend({ stock: [] });
    renderPage();
    expect(await screen.findByText("The store holds no stock right now")).toBeInTheDocument();
    expect(screen.getByTestId("gatepass-add-article")).toBeDisabled();
  });

  it("offers no Make Bill to someone who may not open Sale Voucher", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    expect(screen.queryByTestId("gatepass-make-bill")).not.toBeInTheDocument();
  });

  it("shows the chosen party with its city and current balance", async () => {
    const { api } = createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");

    const partyCard = await screen.findByTestId("party-card");
    // The compact line under the search (owner, 26 Dec 2026): the name is in the search box itself, not repeated.
    expect(screen.getByRole("combobox", { name: copy.gatepass.partyLabel })).toHaveValue("ABC TRADERS");
    expect(partyCard).toHaveTextContent("P-0001 · Lahore");
    // Beside the search: Book No., Current Balance and Limit (owner, 26 Dec 2026).
    expect(screen.getByText("Current Balance")).toBeInTheDocument();
    expect(screen.getByLabelText("Book No.")).toHaveValue("");
    await waitFor(() => expect(screen.getByTestId("party-balance")).toHaveTextContent("Rs 185,000"));
    expect(screen.getByTestId("party-limit")).toHaveTextContent(copy.gatepass.noLimit);
    expect(api.getCurrentPartyBalance).toHaveBeenCalledWith("p-abc");
    expect(screen.getByTestId("gatepass-summary-party")).toHaveTextContent("ABC TRADERS · Lahore");
    expect(screen.getByTestId("gatepass-blocker")).toHaveTextContent("Add an article and enter at least one quantity.");

    // A party that has paid ahead is shown as a credit, not as a bare number.
    await chooseParty("xyz");
    await waitFor(() => expect(screen.getByTestId("party-balance")).toHaveTextContent("Rs 2,500 Cr"));
  });

  it("shows the current balance on a computer that does not hold Accounts too (owner, 26 Dec 2026)", async () => {
    const { api } = createFakeBackend();
    api.getHeldLeases.mockImplementation(async () => ["SALES_DISPATCH"]);
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await waitFor(() => expect(screen.getByTestId("party-balance")).toHaveTextContent("Rs 185,000"));
  });

  // Owner, 25 Nov 2026: as Opening Stock and Stock Adjustment, an article comes on with every size at once.
  it("adds an article with every size at once, sizes down and colours across, one card open at a time, never twice", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");

    await addArticle("sk6");
    const sk6 = card("SK6");
    expect(isExpanded("SK6")).toBe(true);
    const table = within(sk6).getByRole("table");
    // Every colour of any size across, natural order; every size down, natural order.
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Size", "BLUE", "NAVY", "RED"]);
    expect(within(table).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["7/10", "4/6", "Total"]);
    // A box for every colour the size is made in, with what is In Store in dozens (80 and 120 cartons).
    expect(qty("SK6", "BLUE", "7/10")).toBeInTheDocument();
    expect(qty("SK6", "NAVY", "4/6")).toBeInTheDocument();
    expect(screen.getByTestId("current-SK6-BLUE-7/10")).toHaveTextContent("40");
    expect(screen.getByTestId("current-SK6-RED-7/10")).toHaveTextContent("60");
    // A colour the size is not made in has no box, and says so in words.
    expect(screen.queryByLabelText("Quantity for SK6 EVR GENTS NAVY 7/10")).not.toBeInTheDocument();
    expect(screen.getByLabelText("NAVY is not in Product Master in size 7/10. Ask an administrator to add it.")).toBeInTheDocument();

    // The second article opens and the first closes into one line.
    await addArticle("sk12");
    expect(isExpanded("SK12")).toBe(true);
    expect(within(card("SK6")).getByRole("button", { expanded: false })).toBeInTheDocument();
    expect(screen.getByTestId("gatepass-article-meta-SK6")).toHaveTextContent("No quantity entered");
    expect(screen.queryByLabelText("Quantity for SK6 EVR GENTS RED 7/10")).not.toBeInTheDocument();

    // Adding SK6 again just re-opens it.
    await addArticle("sk6");
    expect(screen.getAllByTestId(/^gatepass-article-SK/)).toHaveLength(2);
    expect(isExpanded("SK6")).toBe(true);
    expect(within(card("SK12")).getByRole("button", { expanded: false })).toBeInTheDocument();

    // Clicking a closed card opens it and closes the other.
    await act(async () => {
      fireEvent.click(within(card("SK12")).getByRole("button", { expanded: false }));
    });
    expect(isExpanded("SK12")).toBe(true);
    expect(within(card("SK6")).getByRole("button", { expanded: false })).toBeInTheDocument();
  });

  it("adds up per article, per colour and overall as quantities are typed, live in the summary", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");

    await addArticle("sk6 7/10");
    await typeQty("SK6", "RED", "7/10", "50");
    await typeQty("SK6", "BLUE", "7/10", "20");
    await addArticle("sk12");
    await typeQty("SK12", "BLACK", "4/6", "5");

    expect(screen.getByTestId("gatepass-article-meta-SK6")).toHaveTextContent("2 colors selected · Total Qty: 70");
    const summary = screen.getByTestId("gatepass-summary");
    const sk6Summary = within(summary).getByTestId("gatepass-summary-SK6-7/10");
    expect(within(sk6Summary).getByText("SK6")).toBeInTheDocument();
    expect(within(sk6Summary).getByText("EVR GENTS")).toBeInTheDocument();
    expect(within(sk6Summary).getByText("7/10")).toBeInTheDocument();
    expect(sk6Summary).toHaveTextContent("Total 70");
    expect(within(sk6Summary).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["BLUE20", "RED50"]);
    expect(within(summary).getByTestId("gatepass-summary-SK12-4/6")).toHaveTextContent("Total 5");
    expect(screen.getByTestId("gatepass-summary-counts")).toHaveTextContent("2 Articles · 3 Colors");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("75");
    expect(screen.getByTestId("gatepass-create")).toBeEnabled();
    expect(screen.queryByTestId("gatepass-blocker")).not.toBeInTheDocument();

    // Zero means "not selected": the colour leaves the summary, the article stays.
    await typeQty("SK12", "BLACK", "4/6", "0");
    expect(within(summary).queryByTestId("gatepass-summary-SK12-4/6")).not.toBeInTheDocument();
    expect(screen.getByTestId("gatepass-summary-counts")).toHaveTextContent("1 Article · 2 Colors");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("70");
    expect(card("SK12")).toBeInTheDocument();
  });

  it("types any size of the article in one go, totals each colour under its column, and goes past what the store holds with a warning", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await addArticle("sk6");

    // Both sizes typed without leaving the card: RED 4/6 and RED 7/10 add up under RED.
    await typeQty("SK6", "RED", "4/6", "5");
    await typeQty("SK6", "RED", "7/10", "10");
    const table = within(card("SK6")).getByRole("table");
    const totalRow = within(table).getByRole("rowheader", { name: "Total" }).closest("tr") as HTMLElement;
    expect(within(totalRow).getAllByRole("cell").map((c) => c.textContent)).toEqual(["0", "0", "15"]);
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("15");

    // NAVY 4/6 holds 15 cartons, 7.5 dozen. 7 dozen fits; 8 dozen is one carton more than the store holds.
    await typeQty("SK6", "NAVY", "4/6", "7");
    expect(screen.queryByTestId("below-zero-SK6-NAVY-4/6")).not.toBeInTheDocument();
    // Owner, 12 Nov 2026: past what the store holds is allowed; the box says where the figure goes.
    await typeQty("SK6", "NAVY", "4/6", "8");
    expect(screen.getByTestId("below-zero-SK6-NAVY-4/6")).toHaveTextContent("-0.5");
    // Owner, 26 Dec 2026: no sentence, just the stock it goes to.
    expect(screen.getByTestId("current-SK6-NAVY-4/6").parentElement).toHaveTextContent("In stock 7.5 → -0.5");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("23");
  });

  it("shows In Store, Reserved and Available per colour, warns past Available, and sends the line and the Reflected figure it showed", async () => {
    // SK6 RED 7/10: 5 physically in store, 4 promised to other open gatepasses → 1 may go on this one.
    const { api, created } = createFakeBackend({
      stock: [stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 5, 4), stockRow("v-sk6-blue-710", "SK6", "BLUE", "7/10", 3, 3)],
    });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await addArticle("sk6 7/10");

    // Only the current stock under the box, in dozens: 5 cartons is 2.5 dozen (owner, 25 Nov 2026: no reserved figures).
    expect(screen.getByTestId("current-SK6-RED-7/10")).toHaveTextContent("2.5");
    expect(qty("SK6", "RED", "7/10").closest("td")?.textContent).not.toMatch(/Res|Free|reserved/i);
    // A colour all promised to other gatepasses can still go on this one (owner, 12 Nov 2026).
    expect(qty("SK6", "BLUE", "7/10")).toBeEnabled();

    // Up to the 5 In Store: no warning. 6 is more than the store holds: no error, a warning that In Store
    // goes to -1 (the figure Carton Stock will show), and Create stays open.
    await typeQty("SK6", "RED", "7/10", "2.5");
    expect(screen.queryByTestId("below-zero-SK6-RED-7/10")).not.toBeInTheDocument();
    // 3 dozen is 6 cartons, one more than the 5 In Store.
    await typeQty("SK6", "RED", "7/10", "3");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("below-zero-SK6-RED-7/10")).toHaveTextContent("-0.5");
    expect(qty("SK6", "RED", "7/10")).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByTestId("gatepass-create")).toBeEnabled();

    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(1));
    expect(created[0].lines).toEqual([{ productVariantId: "v-sk6-red-710", quantity: 6, reflectedStockSeen: 1 }]);
  });

  it("shows every colour's own current stock, and it follows the article that is open", async () => {
    createFakeBackend({
      stock: [
        stockRow("v-sk6-blue-710", "SK6", "BLUE", "7/10", 14, 2),
        stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 6),
        stockRow("v-sk12-black-46", "SK12", "BLACK", "4/6", 8, 3),
        stockRow("v-sk12-grey-46", "SK12", "GREY", "4/6", 3, 3),
      ],
    });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    // The current stock under each box, in dozens.
    const inStock = (article: string, colour: string, size: string) => screen.getByTestId(`current-${article}-${colour}-${size}`).textContent;

    await addArticle("sk6");
    expect(inStock("SK6", "BLUE", "7/10")).toBe("7");
    expect(inStock("SK6", "RED", "7/10")).toBe("3");

    await addArticle("sk12");
    expect(inStock("SK12", "BLACK", "4/6")).toBe("4");
    expect(inStock("SK12", "GREY", "4/6")).toBe("1.5");
    expect(within(card("SK6")).queryByRole("table")).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(within(card("SK6")).getByRole("button", { expanded: false }));
    });
    expect(inStock("SK6", "BLUE", "7/10")).toBe("7");
    expect(within(card("SK12")).queryByRole("table")).not.toBeInTheDocument();
  });

  it("lets more than Available through with a warning, refuses a bad quantity inline, and blocks Create only for the bad one", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await addArticle("sk6 7/10");

    // Owner, 12 Nov 2026: more than the store holds goes on the gatepass, and the row says by how much.
    // 65 dozen is 130 cartons against the 120 In Store: 10 cartons, 5 dozen, short.
    await typeQty("SK6", "RED", "7/10", "65");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("below-zero-SK6-RED-7/10")).toHaveTextContent("-5");
    expect(qty("SK6", "RED", "7/10")).toHaveAttribute("aria-describedby", "gp-qty-warning-v-sk6-red-710");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("65");
    expect(screen.getByTestId("gatepass-create")).toBeEnabled();

    await typeQty("SK6", "RED", "7/10", "-5");
    expect(screen.getByRole("alert")).toHaveTextContent("Quantity cannot be negative.");
    expect(qty("SK6", "RED", "7/10")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("gatepass-create")).toBeDisabled();
    expect(screen.getByTestId("gatepass-blocker")).toHaveTextContent("Fix the highlighted quantities first.");
    // A bad line never counts towards the document.
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("0");
    // Smaller than half a dozen is not a whole carton.
    await typeQty("SK6", "RED", "7/10", "2.25");
    expect(screen.getByRole("alert")).toHaveTextContent("Dozens go in halves: 0.5 dozen is one carton.");

    // A closed card with a problem says so on its one line.
    await addArticle("sk12");
    expect(screen.getByTestId("gatepass-article-meta-SK6")).toHaveTextContent("1 quantity needs attention");

    await act(async () => {
      fireEvent.click(within(card("SK6")).getByRole("button", { expanded: false }));
    });
    await typeQty("SK6", "RED", "7/10", "60");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("60");
    expect(screen.getByTestId("gatepass-create")).toBeEnabled();
  });

  it("removes an article together with its quantities", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await addArticle("sk6 7/10");
    await typeQty("SK6", "RED", "7/10", "10");
    await addArticle("sk12");
    await typeQty("SK12", "BLACK", "4/6", "3");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("13");

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Remove SK6 EVR GENTS"));
    });
    expect(screen.queryByTestId("gatepass-article-SK6")).not.toBeInTheDocument();
    expect(screen.queryByTestId("gatepass-summary-SK6-7/10")).not.toBeInTheDocument();
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("3");

    // Added back, it starts clean.
    await addArticle("sk6 7/10");
    expect(qty("SK6", "RED", "7/10").value).toBe("");
  });

  it("shows no picture in an article's bar while the gatepass is written (owner, 26 Dec 2026)", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await addArticle("sk6 7/10");
    await addArticle("sk12");

    expect(within(card("SK6")).queryByRole("img")).not.toBeInTheDocument();
    expect(within(card("SK12")).queryByText("Image not found")).not.toBeInTheDocument();
  });

  it("goes straight to the new gatepass's bill for someone who may bill (owner, 28 Dec 2026)", async () => {
    const { api } = createFakeBackend();
    const onMakeBill = vi.fn();
    renderPage(vi.fn(), onMakeBill);
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await addArticle("sk12");
    await typeQty("SK12", "BLACK", "4/6", "15");
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onMakeBill).toHaveBeenCalledWith("gp-1"));
    expect(onMakeBill).toHaveBeenCalledTimes(1);
  });

  it("shows how many gatepasses have no bill yet, and opens them", async () => {
    const { api } = createFakeBackend();
    Object.assign(api, { countGatepassesByStage: vi.fn(async () => ({ CREATED: 3, BILLED: 5 })) });
    const onOpenNotBilled = vi.fn();
    render(
      <NotificationsProvider>
        <GatepassPage token="token-1" username="clerk" onNavigate={vi.fn()} onMakeBill={vi.fn()} onOpenNotBilled={onOpenNotBilled} />
      </NotificationsProvider>
    );
    const badge = await screen.findByTestId("gatepass-not-billed");
    expect(badge).toHaveTextContent("3 not billed");
    fireEvent.click(badge);
    expect(onOpenNotBilled).toHaveBeenCalledTimes(1);
  });

  it("creates the document with every line in document order and its book number; no rate, discount or amount is ever sent", async () => {
    const { api, created } = createFakeBackend();
    // No billing here, so the new document stays on screen (one who may bill goes straight to its bill: see above).
    const { onNavigate } = renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");

    await addArticle("sk12");
    // Typed in dozens; the backend is sent the cartons (15 dozen = 30 cartons).
    await typeQty("SK12", "BLACK", "4/6", "15");
    await addArticle("sk6 7/10");
    await typeQty("SK6", "RED", "7/10", "25");
    await typeQty("SK6", "BLUE", "7/10", "10");
    await act(async () => {
      // Book No. in place of Bilty No., Via and Remarks (owner, 26 Dec 2026).
      fireEvent.change(screen.getByLabelText("Book No."), { target: { value: " 4471 " } });
    });
    expect(screen.getByTestId("gatepass-summary").textContent).not.toMatch(/rate|discount|amount/i);

    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });

    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(1));
    expect(created[0]).toEqual({
      // One press of Create, one request id (migration 105).
      requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
      partyId: "p-abc",
      // In the order the articles were entered: SK12, then SK6 (owner, 23 Dec 2026).
      lines: [
        { productVariantId: "v-sk12-black-46", quantity: 30, reflectedStockSeen: 40 },
        { productVariantId: "v-sk6-blue-710", quantity: 20, reflectedStockSeen: 80 },
        { productVariantId: "v-sk6-red-710", quantity: 50, reflectedStockSeen: 120 },
      ],
      bookNumber: "4471",
      biltyNumber: null,
      transportVia: null,
      remarks: null,
    });
    expect(api.createGatepass.mock.calls[0][1]).toEqual({ token: "token-1" });
    expect(JSON.stringify(created[0])).not.toMatch(/rate|discount|amount|qrId/i);

    // The stored document takes the draft's place, read-only, in the same two columns.
    const document = await screen.findByTestId("gatepass-document");
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000001");
    expect(screen.getByText("Gatepass Issued", { selector: ".badge" })).toBeInTheDocument();
    expect(within(document).getByTestId("party-card")).toHaveTextContent("ABC TRADERS");
    const facts = within(document).getByTestId("gatepass-document-facts");
    expect(facts).toHaveTextContent(/16 Sept? 2026/);
    expect(facts).toHaveTextContent("clerk");
    expect(facts).toHaveTextContent("Book No.4471");
    // Cards in document order (as entered: SK12, then SK6), the first open with its quantities and no way to change them.
    expect(screen.getAllByTestId(/^gatepass-article-SK/).map((el) => el.getAttribute("data-testid"))).toEqual(["gatepass-article-SK12-4/6", "gatepass-article-SK6-7/10"]);
    expect(screen.getByTestId("qty-SK12-BLACK-4/6")).toHaveTextContent("15");
    expect(screen.getByTestId("available-SK12-BLACK-4/6")).toHaveTextContent("20");
    expect(screen.queryByLabelText(/^Quantity for/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Remove/)).not.toBeInTheDocument();
    expect(screen.getByTestId("gatepass-article-meta-SK6-7/10")).toHaveTextContent("2 colors selected · Total Qty: 35 DZN");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("50");
    expect(screen.getByTestId("gatepass-summary-counts")).toHaveTextContent("2 Articles · 3 Colors");
    expect(screen.getByTestId("gatepass-summary-party")).toHaveTextContent("ABC TRADERS · Lahore");
    expect((screen.getByTestId("gatepass-number-input") as HTMLInputElement).value).toBe("1");
    expect(screen.queryByTestId("gatepass-create")).not.toBeInTheDocument();
    expect(screen.getByTestId("gatepass-print")).toBeInTheDocument();

    // Open in list lives under More (Hick's law, 24 Nov 2026).
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-open-in-list"));
    });
    expect(onNavigate).toHaveBeenCalledWith("gatepass-list", "gp-1");

    // New Gatepass: a clean page, stock re-read from the store.
    const stockCalls = api.listGatepassStoreStock.mock.calls.length;
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-new"));
    });
    await screen.findByTestId("gatepass-articles-section");
    await waitFor(() => expect(api.listGatepassStoreStock.mock.calls.length).toBe(stockCalls + 1));
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("0");
    expect(screen.getByTestId("gatepass-summary-party")).toHaveTextContent("No party selected");
    expect(screen.getByTestId("gatepass-create")).toBeDisabled();
    expect((screen.getByLabelText("Book No.") as HTMLInputElement).value).toBe("");
    // The number box is never blank: on a new document it shows the number that document
    // will get, which is what the desk writes on the paper before anything is saved.
    expect((screen.getByTestId("gatepass-number-input") as HTMLInputElement).value).toBe("2");
    expect(screen.getByTestId("gatepass-number-input").closest(".gp-nav-field")?.textContent).toContain("new");
  });

  it("walks stored documents with ‹ › and Load, keeps the draft underneath, and says so when a number does not exist", async () => {
    const existing = [
      makeDocument(1, { partyId: "p-abc", lines: [{ productVariantId: "v-sk6-red-710", quantity: 5 }] }, STOCK),
      makeDocument(2, { partyId: "p-xyz", lines: [{ productVariantId: "v-sk12-black-46", quantity: 7 }], biltyNumber: "B-2" }, STOCK, "CANCELLED"),
    ];
    const { api } = createFakeBackend({ existing });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await waitFor(() => expect(api.listGatepasses).toHaveBeenCalledWith({ page: 1, pageSize: 1 }, { token: "token-1" }));

    // Something in progress, so we can check it survives a look at old documents.
    await addArticle("sk6 4/6");
    await typeQty("SK6", "NAVY", "4/6", "3");

    // ‹ from a new document opens the latest one.
    expect(screen.getByTestId("gatepass-next")).toBeDisabled();
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-prev"));
    });
    await screen.findByTestId("gatepass-document");
    expect(api.getGatepassByNumber).toHaveBeenCalledWith(2, { token: "token-1" });
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000002");
    expect(screen.getByText("Cancelled", { selector: ".badge" })).toBeInTheDocument();
    expect(screen.getByTestId("gatepass-cancelled-banner")).toHaveTextContent("owner");
    expect(screen.getByTestId("gatepass-cancelled-banner")).toHaveTextContent("Wrong party");
    expect(screen.getByTestId("gatepass-summary-party")).toHaveTextContent("XYZ TRADERS · Karachi");
    // The stored 7 cartons, in dozens.
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("3.5");

    // ‹ again: the one before; at #1 there is nothing earlier.
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-prev"));
    });
    await waitFor(() => expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000001"));
    expect(screen.getByTestId("gatepass-prev")).toBeDisabled();
    expect(screen.getByTestId("qty-SK6-RED-7/10")).toHaveTextContent("2.5");

    // Load by typed number.
    await act(async () => {
      fireEvent.change(screen.getByTestId("gatepass-number-input"), { target: { value: "2" } });
      fireEvent.click(screen.getByTestId("gatepass-load"));
    });
    await waitFor(() => expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000002"));

    // A number that does not exist: told, and the screen stays where it was.
    await act(async () => {
      fireEvent.change(screen.getByTestId("gatepass-number-input"), { target: { value: "9" } });
      fireEvent.keyDown(screen.getByTestId("gatepass-number-input"), { key: "Enter" });
    });
    expect(await screen.findByText("Gatepass #9 does not exist")).toBeInTheDocument();
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000002");

    // › past the latest document: back to the draft, exactly as it was left.
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-next"));
    });
    await screen.findByTestId("gatepass-articles-section");
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass");
    expect(qty("SK6", "NAVY", "4/6").value).toBe("3");
    expect(screen.getByTestId("gatepass-summary-total")).toHaveTextContent("3");
    // Back on the draft, the box shows the number it will be saved as: after #1 and #2, #3.
    expect((screen.getByTestId("gatepass-number-input") as HTMLInputElement).value).toBe("3");
  });

  it("writes the next number in the box by itself, and says whether it exists yet", async () => {
    const existing = [
      makeDocument(1, { partyId: "p-abc", lines: [{ productVariantId: "v-sk6-red-710", quantity: 5 }] }, STOCK),
      makeDocument(2, { partyId: "p-xyz", lines: [{ productVariantId: "v-sk12-black-46", quantity: 7 }] }, STOCK),
    ];
    const { api } = createFakeBackend({ existing });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");

    // A new document: the number it WILL get (latest 2 + 1), marked as not saved yet.
    const box = () => screen.getByTestId("gatepass-number-input") as HTMLInputElement;
    const field = () => box().closest(".gp-nav-field") as HTMLElement;
    await waitFor(() => expect(box().value).toBe("3"));
    expect(field().textContent).toContain("new");

    // The untouched box offers no Load (24 Nov 2026), and Enter on it must not report #3 as missing — it is this document.
    expect(screen.queryByTestId("gatepass-load")).toBeNull();
    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" });
    });
    expect(api.getGatepassByNumber).not.toHaveBeenCalled();
    expect(screen.queryByText("Gatepass #3 does not exist")).toBeNull();

    // Overtype it with a number that does exist and Load opens that document.
    await act(async () => {
      fireEvent.change(box(), { target: { value: "1" } });
      fireEvent.click(screen.getByTestId("gatepass-load"));
    });
    await waitFor(() => expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000001"));
    expect(api.getGatepassByNumber).toHaveBeenCalledWith(1, { token: "token-1" });
    // On a stored document the count replaces the "new" marker.
    expect(box().value).toBe("1");
    expect(field().textContent).toContain("of 2");
  });

  it("asks before New Gatepass throws away a document in progress", async () => {
    createFakeBackend();
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await addArticle("sk12");
    await typeQty("SK12", "BLACK", "4/6", "3");

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-new"));
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(qty("SK12", "BLACK", "4/6").value).toBe("3");

    confirm.mockReturnValue(true);
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-new"));
    });
    expect(screen.queryByTestId("gatepass-article-SK12")).not.toBeInTheDocument();
    expect(await screen.findByText("No articles added")).toBeInTheDocument();
  });

  it("when the backend reports Reflected Stock changed, stays on the document with the live figures in the row and the exact reason", async () => {
    let calls = 0;
    const backend = createFakeBackend({
      createResult: () => {
        calls += 1;
        // Another clerk reserved 40 cartons while this one was working: Current 120, Reserved 40, Reflected 80.
        backend.setStock(STOCK.map((r) => (r.productVariantId === "v-sk6-red-710" ? stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 120, 40) : r)));
        return {
          accepted: false,
          outcome: "STOCK_CHANGED",
          reason: "Available stock changed before the Gatepass could be created. Please review the latest figures.",
          shortages: [{ productVariantId: "v-sk6-red-710", article: "SK6", color: "RED", size: "7/10", requested: 100, currentStock: 120, reserved: 40, reflected: 80, seen: 120 }],
        };
      },
    });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await addArticle("sk6 7/10");
    // 50 dozen: the 100 cartons the backend reports as requested.
    await typeQty("SK6", "RED", "7/10", "50");
    await addArticle("sk12");
    await typeQty("SK12", "BLACK", "4/6", "10");
    const stockCallsBefore = backend.api.listGatepassStoreStock.mock.calls.length;

    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });

    const alert = await screen.findByTestId("gatepass-submit-error");
    expect(alert).toHaveTextContent("Available stock changed before the Gatepass could be created.");
    expect(alert).toHaveTextContent("SK6 / RED / 7/10 — In Store 60, Reserved 20, Available 40, Requested 50 (DZN) (you saw 60)");
    expect(alert).not.toHaveTextContent("Reflected");
    expect(calls).toBe(1);
    expect(screen.queryByTestId("gatepass-document")).not.toBeInTheDocument();
    // The store is re-read, the short article is opened, its row shows the live figures, and the other line
    // is untouched. 100 of the 120 In Store leaves 20, so no warning. Pressing Create again is the operator's decision.
    await waitFor(() => expect(backend.api.listGatepassStoreStock.mock.calls.length).toBe(stockCallsBefore + 1));
    expect(isExpanded("SK6")).toBe(true);
    expect(screen.queryByTestId("below-zero-SK6-RED-7/10")).not.toBeInTheDocument();
    expect(screen.getByTestId("current-SK6-RED-7/10")).toHaveTextContent("60");
    expect(qty("SK6", "RED", "7/10").value).toBe("50");
    expect(screen.getByTestId("gatepass-article-meta-SK12")).toHaveTextContent("Total Qty: 10 DZN");
  });

  it("surfaces an authorisation refusal without pretending anything was created", async () => {
    createFakeBackend({ createResult: () => ({ accepted: false, outcome: "NOT_AUTHORIZED", reason: "Your account does not have Gatepass access." }) });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("xyz");
    await addArticle("sk12");
    await typeQty("SK12", "BLACK", "4/6", "1");
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });
    expect(await screen.findByTestId("gatepass-submit-error")).toHaveTextContent("Your account does not have Gatepass access.");
    expect(screen.queryByTestId("gatepass-document")).not.toBeInTheDocument();
  });
});

describe("Create pressed again while the first is still saving (Monday demo, docs/46 §6 step 8)", () => {
  it("sends one gatepass, not two: the button is held while it saves, and the saved draft is cleared", async () => {
    const { api } = createFakeBackend({ stock: [stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 5)] });
    // The first save does not answer until the test lets it.
    let finish: () => void = () => undefined;
    const original = api.createGatepass.getMockImplementation();
    api.createGatepass.mockImplementationOnce((input: Parameters<NonNullable<typeof original>>[0], opts?: { token?: string }) =>
      new Promise((resolve) => { finish = () => resolve(original ? original(input, opts) : ({ accepted: false } as never)); }));
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await addArticle("sk6 7/10");
    await typeQty("SK6", "RED", "7/10", "2");

    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
      fireEvent.click(screen.getByTestId("gatepass-create"));
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });
    expect(screen.getByTestId("gatepass-create")).toBeDisabled();
    await act(async () => finish());
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(1));
  });
});

// ONE PRESS OF CREATE, ONE REQUEST ID (migration 105). The main process returns the gatepass a request already made,
// or refuses a different one under the same id; these prove the screen sends the id that makes that work.
describe("one press of Create is one gatepass, however the answer is lost (migration 105)", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const requestIdOf = (api: ReturnType<typeof createFakeBackend>["api"], call: number) => (api.createGatepass.mock.calls[call]?.[0] as { requestId: string }).requestId;
  const draftOne = async () => {
    await chooseParty("abc");
    await addArticle("sk6 7/10");
    await typeQty("SK6", "RED", "7/10", "2");
  };
  const pressCreate = () => act(async () => { fireEvent.click(screen.getByTestId("gatepass-create")); });

  beforeEach(() => window.localStorage.clear());

  it("a lost answer keeps the request id for the retry; a definite answer gives the next Create a new one", async () => {
    const { api } = createFakeBackend({ stock: [stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 5)] });
    api.createGatepass.mockRejectedValueOnce(new Error("no answer"));
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await draftOne();

    await pressCreate();
    expect(await screen.findAllByText(copy.gatepass.saveFailed)).not.toHaveLength(0);
    await pressCreate();
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(2));
    expect(requestIdOf(api, 0)).toMatch(UUID);
    expect(requestIdOf(api, 1)).toBe(requestIdOf(api, 0));

    // That one was answered, so the next gatepass is a new request.
    await screen.findByTestId("gatepass-new");
    await act(async () => { fireEvent.click(screen.getByTestId("gatepass-new")); });
    await draftOne();
    await pressCreate();
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(3));
    expect(requestIdOf(api, 2)).not.toBe(requestIdOf(api, 0));
  });

  it("an answer that this Create already made the gatepass says so, and shows that gatepass", async () => {
    const { api } = createFakeBackend({ stock: [stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 5)] });
    const original = api.createGatepass.getMockImplementation()!;
    api.createGatepass.mockImplementationOnce(async (input, opts) => ({ ...(await original(input, opts)), outcome: "ALREADY_SAVED" }));
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await draftOne();
    await pressCreate();
    expect(await screen.findByText(copy.requests.gatepassAlreadySaved("GP-000001"))).toBeInTheDocument();
    expect(screen.queryByText(copy.gatepass.createdToast("GP-000001"))).not.toBeInTheDocument();
  });

  it("a conflict is shown in the main process's words, nothing is reported as made, and Create again asks with the same id", async () => {
    const { api } = createFakeBackend({ stock: [stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 5)] });
    const conflict = "This Create was already recorded as GP-000007, with different details. Nothing new was made.";
    api.createGatepass.mockResolvedValue({ accepted: false, outcome: "REQUEST_CONFLICT", reason: conflict, code: "GP-000007" });
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await draftOne();
    await pressCreate();
    expect((await screen.findAllByText(conflict)).length).toBeGreaterThan(0);
    await pressCreate();
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(2));
    expect(requestIdOf(api, 1)).toBe(requestIdOf(api, 0));
  });

  it("reopened after a restart, it says the Create it never heard back from was recorded, and forgets it", async () => {
    const { api } = createFakeBackend();
    const leftover = crypto.randomUUID();
    window.localStorage.setItem(REQUEST_STORAGE_KEY.GATEPASS, leftover);
    api.findGatepassByRequest.mockResolvedValue({ accepted: true, saved: { id: "g-7", label: "GP-000007" } });
    renderPage();
    expect(await screen.findByText(copy.requests.lastSaveBody("GP-000007"))).toBeInTheDocument();
    expect(api.findGatepassByRequest).toHaveBeenCalledWith(leftover, { token: "token-1" });
    expect(window.localStorage.getItem(REQUEST_STORAGE_KEY.GATEPASS)).toBeNull();
  });

  it("a press still waiting for its answer is remembered, so a restart can ask about it", async () => {
    const { api } = createFakeBackend({ stock: [stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 5)] });
    api.createGatepass.mockImplementationOnce(() => new Promise(() => undefined));
    renderPage();
    await screen.findByTestId("gatepass-articles-section");
    await draftOne();
    await pressCreate();
    await waitFor(() => expect(api.createGatepass).toHaveBeenCalledTimes(1));
    expect(window.localStorage.getItem(REQUEST_STORAGE_KEY.GATEPASS)).toBe(requestIdOf(api, 0));
  });
});

// EDIT (local migration 118): a stored gatepass goes onto the draft in dozens, with the store shown as the edit counts
// it; Save changes needs a reason and sends the cartons with the revision it opened; the document comes back.
describe("GatepassPage edit", () => {
  const createOne = async () => {
    await screen.findByTestId("gatepass-articles-section");
    await chooseParty("abc");
    await addArticle("sk6 7/10");
    // 5 dozen: 10 cartons.
    await typeQty("SK6", "RED", "7/10", "5");
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-create"));
    });
    await screen.findByTestId("gatepass-document");
  };

  it("offers no Edit to someone who may not edit", async () => {
    createFakeBackend();
    renderPage();
    await createOne();
    // Edit lives under More: open it, so its absence means something.
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByTestId("gatepass-open-in-list")).toBeInTheDocument();
    expect(screen.queryByTestId("gatepass-edit")).not.toBeInTheDocument();
  });

  it("edits a stored gatepass in dozens, needs a reason, and saves the cartons with the revision it opened", async () => {
    const { api } = createFakeBackend();
    renderPage(vi.fn(), undefined, true);
    await createOne();

    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-edit"));
    });
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Edit GP-000001");
    expect(screen.getByTestId("gatepass-edit-bar")).toHaveTextContent("Its number stays the same");
    // The stored 10 cartons read back as the 5 dozen they are.
    expect(qty("SK6", "RED", "7/10").value).toBe("5");

    await typeQty("SK6", "RED", "7/10", "7");
    expect(screen.getByTestId("gatepass-edit-save")).toBeDisabled();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Reason for the edit"), { target: { value: "typed cartons, meant dozens" } });
    });
    expect(screen.getByTestId("gatepass-edit-save")).toBeEnabled();
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-edit-save"));
    });

    await waitFor(() => expect(api.editGatepass).toHaveBeenCalledTimes(1));
    expect(api.editGatepass.mock.calls[0][0]).toEqual({
      gatepassId: "gp-1", revisionNo: 1, partyId: "p-abc", reason: "typed cartons, meant dozens",
      lines: [{ productVariantId: "v-sk6-red-710", quantity: 14, reflectedStockSeen: 120 }],
      bookNumber: null, biltyNumber: null, transportVia: null, remarks: null,
    });
    // The edited document is shown again, read-only, under the same number.
    await screen.findByTestId("gatepass-document");
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000001");
    expect(screen.getByTestId("qty-SK6-RED-7/10")).toHaveTextContent("7");
  });

  it("cancels an edit back to the stored gatepass, unchanged", async () => {
    const { api } = createFakeBackend();
    renderPage(vi.fn(), undefined, true);
    await createOne();
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-edit"));
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(async () => {
      fireEvent.click(screen.getByTestId("gatepass-edit-cancel"));
    });
    expect(screen.getByTestId("gatepass-title")).toHaveTextContent("Gatepass GP-000001");
    expect(api.editGatepass).not.toHaveBeenCalled();
  });
});

// Owner, 28 Nov 2026: "i am clicking on + in gatepass but it is not showing input box. dont do the + thing keep
// everything open". SK6 is made in NAVY only in 4/6 and BLUE only in 7/10: opened by an administrator where Product
// Master is written, the gaps are added by themselves and every cell has its box, with no "+" anywhere.
describe("GatepassPage keeps every colour open in every size", () => {
  const ADMIN: AuthUser = { id: "u-admin", username: "owner", role: "ADMIN", accessStatus: "APPROVED", permissions: [], lastLoginAt: null };

  const showAsAdmin = (masterData: boolean) => {
    const backend = createFakeBackend();
    const api = backend.api as typeof backend.api & Record<string, unknown>;
    api.getWriteLeases = vi.fn(async () => [{ domain: "MASTER_DATA", canWrite: masterData, reason: masterData ? null : "HELD_ELSEWHERE", holderLabel: masterData ? null : "PC 1" }]);
    let stock = STOCK;
    api.addArticleColor = vi.fn(async ({ article, color }: { article: string; color: string }) => {
      const sizes = [...new Set(stock.filter((r) => r.article === article).map((r) => r.size))];
      stock = [...stock, ...sizes.filter((size) => !stock.some((r) => r.article === article && r.color === color && r.size === size))
        .map((size) => stockRow(`v-new-${color}-${size}`, article, color, size, 0))];
      backend.setStock(stock);
      return { accepted: true, color, added: 1, existing: 1 };
    });
    render(
      <SessionProvider user={ADMIN} token="token-1">
        <NotificationsProvider>
          <GatepassPage token="token-1" username="owner" onNavigate={vi.fn()} />
        </NotificationsProvider>
      </SessionProvider>
    );
    return api;
  };

  it("adds the missing colours by itself when the article opens, and every cell gets a box", async () => {
    const api = showAsAdmin(true);
    await addArticle("SK6");
    await waitFor(() => expect(api.addArticleColor).toHaveBeenCalledTimes(2));
    expect(api.addArticleColor).toHaveBeenCalledWith({ article: "SK6", color: "BLUE" });
    expect(api.addArticleColor).toHaveBeenCalledWith({ article: "SK6", color: "NAVY" });
    await waitFor(() => expect(qty("SK6", "NAVY", "7/10")).toBeInTheDocument());
    expect(qty("SK6", "BLUE", "4/6")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /to Product Master/ })).toBeNull();
    expect(screen.queryByText(copy.missingSize.notInMaster)).toBeNull();
  });

  it("adds nothing and offers no + where Product Master is not written", async () => {
    const api = showAsAdmin(false);
    await addArticle("SK6");
    expect(await screen.findAllByText(copy.missingSize.notInMaster)).toHaveLength(2);
    expect(api.addArticleColor).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /to Product Master/ })).toBeNull();
  });
});
