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
