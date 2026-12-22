import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SqliteDatabase } from "@erp/data";

// A showroom computer reads the ledgers of the parties ticked Showroom only (owner, 21 Dec 2026); a factory one, all.

let site = "SHOWROOM";
vi.mock("./ownSite", () => ({ ownSite: async () => site }));
const { onlyShowroomParties, showroomMayNotRead } = await import("./showroomParties");

const PARTIES: Record<string, { showroomAllowed: boolean }> = { ali: { showroomAllowed: true }, mama: { showroomAllowed: false } };
const db = { getParty: (id: string) => PARTIES[id] ?? null } as unknown as SqliteDatabase;
const rows = [{ partyId: "ali" }, { partyId: "mama" }, { partyId: "gone" }];

describe("showroom parties", () => {
  beforeEach(() => { site = "SHOWROOM"; });

  it("on a showroom computer, lists and reads only the parties ticked Showroom", async () => {
    expect((await onlyShowroomParties(db, rows)).map((row) => row.partyId)).toEqual(["ali"]);
    expect(await showroomMayNotRead(db, "ali")).toBe(false);
    expect(await showroomMayNotRead(db, "mama")).toBe(true);
    expect(await showroomMayNotRead(db, "gone")).toBe(true);
  });

  it("on a factory computer, every party", async () => {
    site = "FACTORY";
    expect(await onlyShowroomParties(db, rows)).toHaveLength(3);
    expect(await showroomMayNotRead(db, "mama")).toBe(false);
  });
});
