// THIS COMPUTER'S SITE (docs/65 phase 4): the factory, or the showroom. PC1 sets it in the Computers tab (cloud 063);
// each pass keeps it locally (cloudSyncPass refreshDeviceSite), so it holds offline too. A computer never given one is
// a factory computer. A showroom computer opens with the showroom's screens only, and writes only the showroom's
// steps of a Stock Transfer.
//
// A development copy (never an installed one) can be started as a showroom computer with ERP_PREVIEW_SITE=SHOWROOM,
// because it never talks to the cloud that would name its site.

import { SITE, siteOf, type Site } from "@erp/domain";
import type { SqliteDatabase } from "@erp/data";

export const PREVIEW_SITE_ENV = "ERP_PREVIEW_SITE";

async function previewSite(): Promise<Site | null> {
  const asked = process.env[PREVIEW_SITE_ENV];
  if (asked === undefined || asked === "") return null;
  const { app } = await import("electron");
  return app.isPackaged ? null : siteOf(asked);
}

/** This computer's site, as kept from the last pass; the factory when none was ever read. */
export async function ownSite(db: Pick<SqliteDatabase, "db">): Promise<Site> {
  const preview = await previewSite();
  if (preview !== null) return preview;
  try {
    const sync = await import("@erp/sync");
    return siteOf(sync.keptDeviceSite(db.db));
  } catch {
    // No sync settings to read (a database before them): a computer with no site is a factory one.
    return SITE.FACTORY;
  }
}
