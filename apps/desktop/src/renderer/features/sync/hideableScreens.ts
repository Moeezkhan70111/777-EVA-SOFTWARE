import type { AppRoute } from "../../app/routes";
import { NAV_SECTIONS, type NavSection } from "../navigation/navCatalogue";

// Which pages PC1 may hide on a computer: every page of the sidebar, except the ones a person needs to
// find their way back. Dashboard is where every computer lands; Profile is where this is changed from.

export const NEVER_HIDDEN_SCREENS: ReadonlySet<string> = new Set<AppRoute>(["dashboard", "profile", "change-password"]);

/** The sidebar's sections, each holding only the pages that can be hidden. */
export const HIDEABLE_SECTIONS: readonly NavSection[] = NAV_SECTIONS.map((section) => ({
  ...section,
  items: section.items.filter((entry) => !NEVER_HIDDEN_SCREENS.has(entry.route)),
})).filter((section) => section.items.length > 0);
