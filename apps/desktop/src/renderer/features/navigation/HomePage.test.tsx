import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomePage } from "./HomePage";
import type { AuthUser } from "../../types/desktopApi";
import { LEDGER_ROUTES } from "../parties/ledgerVisibility";

const user = (permissions: string[], role: AuthUser["role"] = "USER"): AuthUser => ({
  id: "u-1",
  username: "aslam",
  role,
  accessStatus: "APPROVED",
  permissions,
  lastLoginAt: null,
});

describe("HomePage", () => {
  it("explains what to do when the role has nothing assigned", () => {
    render(<HomePage user={user([])} onNavigate={vi.fn()} listAllPages />);
    expect(screen.getByRole("status")).toHaveTextContent("No pages assigned yet");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("shows a tile for each assigned page, grouped by section", () => {
    render(<HomePage user={user(["stock", "sale-voucher-form", "customer-ledger"])} onNavigate={vi.fn()} listAllPages />);
    expect(screen.getByRole("heading", { name: "Inventory" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Billing" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Scanning" })).not.toBeInTheDocument();
    // Stock also opens the Raw Material workspace (routeAnyPermission), so it brings two tiles.
    expect(screen.getAllByRole("button").map((tile) => tile.querySelector("strong")?.textContent)).toEqual([
      "Current Stock",
      "Raw Material",
      "Sale Voucher",
      "Customer Ledger",
    ]);
  });

  it("leaves out the pages this computer does not offer, whatever the role: supplier ledgers off the Accounts holder", () => {
    render(<HomePage user={user(["sale-voucher-form", "customer-ledger", "supplier-balance"])} onNavigate={vi.fn()} hiddenRoutes={LEDGER_ROUTES} listAllPages />);
    expect(screen.getAllByRole("button").map((tile) => tile.querySelector("strong")?.textContent)).toEqual(["Sale Voucher", "Customer Ledger"]);
  });

  it("opens the page behind a tile", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["live-dispatch"])} onNavigate={onNavigate} listAllPages />);
    fireEvent.click(screen.getByRole("button", { name: /Live Dispatch/ }));
    expect(onNavigate).toHaveBeenCalledWith("live-dispatch");
  });

  it("draws Machine Program as the large dashboard card, with its artwork, and opens it", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["machine-program", "stock"])} onNavigate={onNavigate} listAllPages />);

    const card = screen.getByRole("button", { name: /Machine Program/ });
    expect(card).toHaveClass("feature-card");
    // The last word is the accent; the description is still read out.
    expect(card.querySelector(".feature-card-title-accent")).toHaveTextContent("Program");
    expect(card).toHaveAccessibleName("Machine Program");
    expect(card).toHaveAccessibleDescription("Carton QRs generated, per item");
    // The artwork is decoration: present, but not read twice.
    const art = card.querySelector("img");
    expect(art).toHaveAttribute("src", "./assets/machines/machine.png");
    expect(art).toHaveAttribute("alt", "");

    // Pages without artwork keep the compact tile.
    expect(screen.getByRole("button", { name: /Current Stock/ })).toHaveClass("nav-tile");

    fireEvent.click(card);
    expect(onNavigate).toHaveBeenCalledWith("machine-program");
  });

  it("names the user's role, and leaves the page's title to the page header", () => {
    render(<HomePage user={{ ...user(["gatepass"]), roleName: "Munshi" }} onNavigate={vi.fn()} />);
    expect(screen.getByText("Munshi")).toHaveClass("nav-page-desk");
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });

  it("falls back to Administrator for an admin without a role, and says nothing for anyone else", () => {
    const { unmount } = render(<HomePage user={user([], "ADMIN")} onNavigate={vi.fn()} />);
    expect(screen.getByText("Administrator")).toHaveClass("nav-page-desk");
    unmount();
    render(<HomePage user={user(["stock"])} onNavigate={vi.fn()} listAllPages />);
    expect(document.querySelector(".nav-page-desk")).not.toBeInTheDocument();
  });

  it("writes every card name in normal case, its last word in the accent", () => {
    render(<HomePage user={user(["machine-program", "gatepass"])} onNavigate={vi.fn()} listAllPages />);
    const titles = Array.from(document.querySelectorAll(".feature-card-title"));
    expect(titles.map((title) => title.textContent)).toEqual(["Machine Program", "Create Gatepass", "Gatepass List"]);
    expect(titles.map((title) => title.querySelector(".feature-card-title-accent")?.textContent)).toEqual(["Program", "Gatepass", "List"]);
  });

  it("puts no heading over the large cards — each card names its page", () => {
    render(<HomePage user={user(["machine-program", "stock"])} onNavigate={vi.fn()} listAllPages />);
    expect(screen.queryByRole("heading", { name: "Machine Program" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Inventory" })).toBeInTheDocument();
  });

  it("puts Create Gatepass and Gatepass List next to Machine Program, in green", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["machine-program", "gatepass"])} onNavigate={onNavigate} listAllPages />);

    const cards = document.querySelectorAll(".nav-page-grid--feature > .feature-card");
    expect(Array.from(cards).map((card) => card.querySelector(".feature-card-title")?.textContent)).toEqual([
      "Machine Program",
      "Create Gatepass",
      "Gatepass List",
    ]);

    const gatepass = screen.getByRole("button", { name: "Create Gatepass" });
    expect(gatepass).toHaveClass("feature-card--green");
    expect(gatepass.querySelector("img")).toHaveAttribute("src", "./assets/gatepass/create-gatepass.png");
    // Its artwork brings its own cloud and sparks, so the card draws none.
    expect(gatepass.querySelector(".feature-card-cloud")).toBeNull();
    expect(screen.getByRole("button", { name: "Machine Program" }).querySelector(".feature-card-cloud")).not.toBeNull();

    // Gatepass List: the vector artwork, with the card's own green cloud behind it.
    const list = screen.getByRole("button", { name: "Gatepass List" });
    expect(list).toHaveClass("feature-card--green");
    expect(list.querySelector("img")).toHaveAttribute("src", "./assets/gatepass/gatepass-list.svg");
    expect(list.querySelector(".feature-card-cloud")).not.toBeNull();
    // Every Gatepass page is a large card now, so the section needs no heading or tiles.
    expect(screen.queryByRole("heading", { name: "Gatepass" })).not.toBeInTheDocument();
    expect(document.querySelector(".nav-tile")).toBeNull();

    fireEvent.click(gatepass);
    expect(onNavigate).toHaveBeenCalledWith("gatepass");
  });

});

describe("HomePage — the Dashboard's own cards", () => {
  const cardNames = () => screen.queryAllByRole("button").map((card) => card.getAttribute("data-testid"));

  it("shows both stock cards to a profile holding both, and nothing else", () => {
    render(<HomePage user={user(["stock.upper.view", "stock.dana.view", "machine-program", "stock"])} onNavigate={vi.fn()} />);
    expect(cardNames()).toEqual(["nav-tile-upper-stock", "nav-tile-dana-stock"]);
  });

  it("shows only the card a profile may open", () => {
    const { unmount } = render(<HomePage user={user(["stock.upper.view"])} onNavigate={vi.fn()} />);
    expect(cardNames()).toEqual(["nav-tile-upper-stock"]);
    unmount();
    render(<HomePage user={user(["stock.dana.view"])} onNavigate={vi.fn()} />);
    expect(cardNames()).toEqual(["nav-tile-dana-stock"]);
  });

  it("points a profile with neither card at the sidebar, rather than showing a blank page", () => {
    render(<HomePage user={user(["stock", "gatepass"])} onNavigate={vi.fn()} />);
    expect(cardNames()).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("Your pages are in the sidebar");
  });

  it("shows an administrator Carton Stock first, then both stock cards, Daily Production, Enter Orders, Pending Orders, Customer Balance, Salaries and Pictures, and Carton Stock opens its page", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user([], "ADMIN")} onNavigate={onNavigate} />);
    expect(cardNames()).toEqual(["nav-tile-carton-stock", "nav-tile-upper-stock", "nav-tile-dana-stock", "nav-tile-daily-production", "nav-tile-orders-entry", "nav-tile-pending-orders", "nav-tile-customer-balance", "nav-tile-salaries", "nav-tile-pictures"]);
    const card = screen.getByRole("button", { name: "Carton Stock" });
    expect(card.querySelector("img")).toHaveAttribute("src", "./assets/stock/carton-stock.png");
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenLastCalledWith("carton-stock");
  });

  // Owner, 25 Nov 2026: Customer Balance is a Dashboard card, for whoever may see it, where the ledgers are offered.
  it("shows the Customer Balance card, with its own picture, and it opens the page; not where the ledgers are hidden", () => {
    const onNavigate = vi.fn();
    const view = render(<HomePage user={user(["customer-balance"])} onNavigate={onNavigate} />);
    expect(cardNames()).toEqual(["nav-tile-customer-balance"]);
    const card = screen.getByRole("button", { name: "Customer Balance" });
    expect(card.querySelector("img")).toHaveAttribute("src", "./assets/billing/customer-balance.png");
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenLastCalledWith("customer-balance");
    view.unmount();
    render(<HomePage user={user(["customer-balance"])} onNavigate={onNavigate} hiddenRoutes={new Set(["customer-balance"])} />);
    expect(cardNames()).toEqual([]);
  });

  // Owner, 27 Nov 2026: "add a new card on dashboard named as Salaries".
  it("shows the Salaries card, with its own picture, to someone given Salaries, and it opens the page", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["salaries"])} onNavigate={onNavigate} />);
    expect(cardNames()).toEqual(["nav-tile-salaries"]);
    const card = screen.getByRole("button", { name: "Salaries" });
    expect(card.querySelector("img")).toHaveAttribute("src", "./assets/billing/salaries.png");
    // The owner's design, 29 Nov 2026: the sky card's layout in green.
    expect(card).toHaveClass("feature-card--sky", "feature-card--mint");
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenLastCalledWith("salaries");
  });

  // Owner, 29 Nov 2026: "make a card named pictures".
  it("shows the Pictures card, with its own picture, to someone given Pictures, and it opens the page", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["pictures"])} onNavigate={onNavigate} />);
    expect(cardNames()).toEqual(["nav-tile-pictures"]);
    const card = screen.getByRole("button", { name: "Pictures" });
    expect(card.querySelector("img")).toHaveAttribute("src", "./assets/pictures/pictures.svg");
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenLastCalledWith("pictures");
  });

  // Owner, 24 Nov 2026: Enter Orders is a Dashboard card too, beside Pending Orders.
  it("shows the Enter Orders card, with its own picture, to someone given Enter Orders, and it opens the page", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["orders-enter"])} onNavigate={onNavigate} />);
    expect(cardNames()).toEqual(["nav-tile-orders-entry"]);
    const card = screen.getByRole("button", { name: "Enter Orders" });
    expect(card.querySelector("img")).toHaveAttribute("src", "./assets/orders/enter-orders.png");
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenLastCalledWith("orders-entry");
  });

  it("shows the Pending Orders card, with its own picture, to someone given Pending Orders, and it opens the page", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["pending-orders"])} onNavigate={onNavigate} />);
    expect(cardNames()).toEqual(["nav-tile-pending-orders"]);
    const card = screen.getByRole("button", { name: "Pending Orders" });
    expect(card.querySelector("img")).toHaveAttribute("src", "./assets/orders/pending-orders.png");
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenLastCalledWith("pending-orders");
  });

  // No role can be given carton-stock: the role editor never offers it (navCatalogue.test, ADMIN_ONLY_ROUTES).
  it("never shows the Carton Stock card to anyone but an administrator", () => {
    render(<HomePage user={user(["stock.upper.view", "stock.dana.view", "stock", "store-scanning"])} onNavigate={vi.fn()} />);
    expect(cardNames()).toEqual(["nav-tile-upper-stock", "nav-tile-dana-stock"]);
  });

  it("opens each card's own page, and names it", () => {
    const onNavigate = vi.fn();
    render(<HomePage user={user(["stock.upper.view", "stock.dana.view"])} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("button", { name: "Upper Stock" }));
    expect(onNavigate).toHaveBeenLastCalledWith("upper-stock");
    fireEvent.click(screen.getByRole("button", { name: "Dana Stock" }));
    expect(onNavigate).toHaveBeenLastCalledWith("dana-stock");
    expect(screen.getByRole("button", { name: "Dana Stock" }).querySelector(".feature-card-badge svg")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dana Stock" }).querySelector("img")).toHaveAttribute("src", "./assets/stock/dana-stock.png");
  });

  it("keeps every page within reach of a user with no sidebar", () => {
    render(<HomePage user={user(["stock.dana.view", "machine-program", "stock"])} onNavigate={vi.fn()} listAllPages />);
    expect(cardNames()).toEqual(["nav-tile-dana-stock", "nav-tile-machine-program", "nav-tile-stock", "nav-tile-raw-material"]);
  });
});
