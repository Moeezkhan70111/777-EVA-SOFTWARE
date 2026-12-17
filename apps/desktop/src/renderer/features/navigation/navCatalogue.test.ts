import { describe, expect, it } from "vitest";
import { ADMIN_ONLY_ROUTES, NAV_SECTIONS, visibleNavSections } from "./navCatalogue";
import { routeAnyPermission, routePermission } from "../auth/session";
import { NAV_PERMISSION_MODULES } from "../../components/layout/Navbar";
import { isRouteActive } from "../../app/visibleSections";
import type { AuthUser } from "../../types/desktopApi";

const user = (permissions: string[], role: AuthUser["role"] = "USER"): AuthUser => ({
  id: "u-1",
  username: "aslam",
  role,
  accessStatus: "APPROVED",
  permissions,
  lastLoginAt: null,
});

const allItems = NAV_SECTIONS.flatMap((section) => section.items);

/** Every permission code the role editor offers. */
const assignable = new Set<string>(
  NAV_PERMISSION_MODULES.flatMap((module) =>
    module.children.length > 0 ? module.children.map(([code]) => code) : [module.id]
  )
);

describe("navigation catalogue", () => {
  it("lists each page once", () => {
    const routes = allItems.map((item) => item.route);
    expect(new Set(routes).size).toBe(routes.length);
  });

  // A card with no permission behind it would appear for every user, whatever their role.
  it("puts every card behind a permission", () => {
    for (const item of allItems) {
      const gated = routePermission[item.route] !== undefined || routeAnyPermission[item.route] !== undefined;
      expect(gated, `${item.route} has no permission`).toBe(true);
    }
  });

  // Otherwise an administrator could never give a role that card.
  it("can be assigned in the role editor, card by card", () => {
    for (const item of allItems) {
      const codes = routeAnyPermission[item.route] ?? [routePermission[item.route]];
      const offered = codes.some((code) => code !== undefined && assignable.has(code));
      expect(offered, `${item.route} cannot be assigned`).toBe(!ADMIN_ONLY_ROUTES.has(item.route));
    }
  });

  // Carton adjustments are for administrators alone (owner, 6 Nov). The main process enforces it too.
  it("shows an administrator-only page to an administrator and to no role", () => {
    expect(ADMIN_ONLY_ROUTES).toEqual(new Set(["stock-adjustment"]));
    const routesFor = (shown: ReturnType<typeof visibleNavSections>) => shown.flatMap((section) => section.items.map((entry) => entry.route));
    expect(routesFor(visibleNavSections(user([...assignable])))).not.toContain("stock-adjustment");
  });

  // The showroom's people (docs/65 phase 4): Showroom opens Carton Stock and Stock Transfer, and nothing else of stock.
  it("opens Carton Stock and Stock Transfer to a role given Showroom", () => {
    const routes = visibleNavSections(user(["showroom"])).flatMap((section) => section.items.map((entry) => entry.route));
    expect(routes).toContain("carton-stock");
    expect(routes).toContain("stock-transfer");
    expect(routes).not.toContain("stock-adjustment");
  });

  it("no longer offers the retired navbar permission", () => {
    expect(assignable.has("navbar")).toBe(false);
  });

  it("shows a role nothing until something is assigned", () => {
    expect(visibleNavSections(user([]))).toEqual([]);
    expect(visibleNavSections(null)).toEqual([]);
  });

  it("shows an administrator every page", () => {
    const visible = visibleNavSections(user([], "ADMIN")).flatMap((section) => section.items);
    // Every page but the ones retired on 13 Dec 2026 (app/visibleSections.ts).
    expect(visible).toHaveLength(allItems.filter((item) => isRouteActive(item.route)).length);
  });

  it("keeps Machine Program out of Inventory, as a page of its own", () => {
    const inventory = NAV_SECTIONS.find((section) => section.id === "inventory");
    expect(inventory?.items.some((item) => item.route === "machine-program")).toBe(false);
    const own = NAV_SECTIONS.find((section) => section.id === "machineProgram");
    expect(own?.standalone).toBe(true);
    expect(own?.items.map((item) => item.route)).toEqual(["machine-program"]);
  });

  it("shows a Munshi the pages they were given; the Munshi Station itself is retired", () => {
    const routes = visibleNavSections(user(["munshi", "gatepass"])).flatMap((section) =>
      section.items.map((item) => item.route)
    );
    expect(routes).toEqual(["gatepass", "gatepass-list"]);
  });
});

describe("Upper Stock and Dana Stock in the catalogue", () => {
  it("are offered in the role editor one by one", () => {
    expect(assignable.has("stock.upper.view")).toBe(true);
    expect(assignable.has("stock.dana.view")).toBe(true);
  });

  it("list in the sidebar only for the profile that holds them", () => {
    const routes = (permissions: string[]) => visibleNavSections(user(permissions)).flatMap((section) => section.items.map((item) => item.route));
    expect(routes(["stock.upper.view"])).toEqual(["upper-stock"]);
    expect(routes(["stock.dana.view"])).toEqual(["dana-stock"]);
    expect(routes(["stock.upper.view", "stock.dana.view"])).toEqual(["upper-stock", "dana-stock"]);
  });
});
