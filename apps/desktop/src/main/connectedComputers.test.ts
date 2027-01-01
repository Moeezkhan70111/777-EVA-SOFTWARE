// @vitest-environment node
import { describe, expect, it } from "vitest";
import { connectedComputers } from "./connectedComputers";

describe("connected computers", () => {
  it("lists every reporting computer with the leases it holds, this computer first", () => {
    const rows = connectedComputers(
      [
        { deviceId: "pc3", label: "PC3", reportedAt: "2026-12-16T08:00:00.000Z", signedIn: [{ username: "Boss", active: true }] },
        { deviceId: "pc1", label: "PC1", reportedAt: "2026-12-16T09:00:00.000Z", signedIn: [] },
        { deviceId: "pc2", label: "PC2", reportedAt: "2026-12-16T09:01:00.000Z", signedIn: null },
      ],
      [
        { domain: "ORDERS", holderDeviceId: "pc3", holderLabel: "PC3" },
        { domain: "CARTON_STOCK", holderDeviceId: "pc1", holderLabel: "PC1" },
        { domain: "ACCOUNTS", holderDeviceId: "pc1", holderLabel: "PC1" },
        { domain: "APPROVALS", holderDeviceId: null, holderLabel: null },
      ],
      "pc1",
    );
    expect(rows.map((row) => [row.label, row.thisComputer, row.domains, row.signedIn])).toEqual([
      ["PC1", true, ["ACCOUNTS", "CARTON_STOCK"], []],
      ["PC2", false, [], null],
      ["PC3", false, ["ORDERS"], [{ username: "Boss", active: true }]],
    ]);
  });

  it("still lists a lease holder that has never reported", () => {
    const rows = connectedComputers([], [{ domain: "PARTIES", holderDeviceId: "pc4", holderLabel: "PC4" }], "pc1");
    expect(rows).toEqual([{ deviceId: "pc4", label: "PC4", lastSeenAt: null, thisComputer: false, domains: ["PARTIES"], signedIn: null, hiddenScreens: null, outboxPending: null, site: null }]);
  });

  it("gives each computer its hidden pages when the cloud keeps lists, none listed meaning none hidden", () => {
    const rows = connectedComputers(
      [{ deviceId: "pc2", label: "PC2", reportedAt: "2026-12-16T09:01:00.000Z", signedIn: [] }, { deviceId: "pc3", label: "PC3", reportedAt: "2026-12-16T09:01:00.000Z", signedIn: [] }],
      [],
      "pc1",
      new Map([["pc2", ["pictures"]]]),
    );
    expect(rows.map((row) => [row.label, row.hiddenScreens])).toEqual([["PC2", ["pictures"]], ["PC3", []]]);
  });

  it("gives each computer its site when the cloud keeps sites, none named meaning the factory", () => {
    const rows = connectedComputers(
      [{ deviceId: "pc2", label: "PC2", reportedAt: "2026-12-17T09:01:00.000Z", signedIn: [] }, { deviceId: "pc5", label: "PC5", reportedAt: "2026-12-17T09:01:00.000Z", signedIn: [] }],
      [],
      "pc1",
      null,
      new Map([["pc5", "SHOWROOM"]]),
    );
    expect(rows.map((row) => [row.label, row.site])).toEqual([["PC2", "FACTORY"], ["PC5", "SHOWROOM"]]);
  });
});
