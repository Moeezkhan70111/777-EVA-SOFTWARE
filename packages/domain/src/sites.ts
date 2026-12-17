// Sites: the factory and its showroom (owner, 17 Dec 2026; docs/65).
//
// Every computer belongs to a site. A computer, or a record, with no site is a FACTORY one, so all
// that existed before sites keeps its meaning without being rewritten.

export const SITE = {
  FACTORY: "FACTORY",
  SHOWROOM: "SHOWROOM",
} as const;

export type Site = (typeof SITE)[keyof typeof SITE];

export const SITES: readonly Site[] = [SITE.FACTORY, SITE.SHOWROOM];

/** The site a stored or received value names; anything else, or nothing, is the factory. */
export function siteOf(value: unknown): Site {
  return value === SITE.SHOWROOM ? SITE.SHOWROOM : SITE.FACTORY;
}

// ─── Stock by site (docs/65 phase 2) ─────────────────────────────────────────

/**
 * Where each site's cartons sit in stock_projection_by_location. The factory's are the store's
 * WAREHOUSE rows, which every factory figure (Current Stock, a gatepass's take) already reads alone,
 * so showroom cartons can never look free to a factory gatepass.
 */
export const SITE_STOCK_LOCATION_TYPE: Readonly<Record<Site, string>> = {
  FACTORY: "WAREHOUSE",
  SHOWROOM: "SHOWROOM",
};

/** The three ways the stock pages show cartons: both sites together, or one site. */
/** Cartons on the road between the sites: a Stock Transfer sent and not yet received (docs/65 phase 3). */
export const TRANSIT_LOCATION_TYPE = "TRANSIT";

export const STOCK_VIEW = {
  ALL: "ALL",
  FACTORY: SITE.FACTORY,
  SHOWROOM: SITE.SHOWROOM,
  /** Sent and not yet received (docs/65 phase 3). */
  TRANSIT: "TRANSIT",
} as const;

export type StockView = (typeof STOCK_VIEW)[keyof typeof STOCK_VIEW];

export const STOCK_VIEWS: readonly StockView[] = [STOCK_VIEW.ALL, STOCK_VIEW.FACTORY, STOCK_VIEW.SHOWROOM, STOCK_VIEW.TRANSIT];

/** A view as asked for; anything else is the factory's, the figure the pages always showed. */
export function readStockView(value: unknown): StockView {
  return STOCK_VIEWS.find((view) => view === value) ?? STOCK_VIEW.FACTORY;
}

/** The location types a view adds up. All is every carton the company has: both sites and what is on the road. */
export function stockLocationTypesOf(view: StockView): string[] {
  if (view === STOCK_VIEW.ALL) return [...SITES.map((site) => SITE_STOCK_LOCATION_TYPE[site]), TRANSIT_LOCATION_TYPE];
  if (view === STOCK_VIEW.TRANSIT) return [TRANSIT_LOCATION_TYPE];
  return [SITE_STOCK_LOCATION_TYPE[view]];
}
