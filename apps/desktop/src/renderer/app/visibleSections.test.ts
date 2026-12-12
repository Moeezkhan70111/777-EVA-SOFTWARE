import { describe, expect, it } from "vitest";
import { isRouteActive, RETIRED_ROUTES } from "./visibleSections";
import { visibleNavSections } from "../features/navigation/navCatalogue";
import type { AuthUser } from "../types/desktopApi";

const admin: AuthUser = { id: "u-1", username: "owner", role: "ADMIN", accessStatus: "APPROVED", permissions: [], lastLoginAt: null };
const offered = () => visibleNavSections(admin).flatMap((section) => section.items.map((item) => item.route));

describe("retired screens (owner, 13 Dec 2026)", () => {
  it("are never offered in the sidebar or on Home, even to an administrator", () => {
    const routes = offered();
    for (const route of RETIRED_ROUTES) expect(routes, route).not.toContain(route);
  });

  it("leave every screen the business works in", () => {
    const routes = offered();
    for (const route of ["gatepass", "gatepass-list", "gatepass-dispatch", "sale-voucher-list", "cash-voucher-form", "claim-voucher",
      "customer-ledger", "customer-balance", "carton-stock", "stock-adjustment", "manual-production", "daily-production",
      "upper-stock", "dana-stock", "raw-material", "store-receiving", "party-list", "product-list", "orders-entry", "pending-orders",
      "salaries", "pictures", "settings"] as const) {
      expect(routes, route).toContain(route);
      expect(isRouteActive(route), route).toBe(true);
    }
  });
});
