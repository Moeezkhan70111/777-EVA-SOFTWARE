import React, { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LEASE_DOMAIN, type LeaseDomain } from "@erp/domain";
import { ReadOnlyNotice } from "../shared/ReadOnlyNotice";
import { ReadOnlyProvider } from "../../state/ReadOnlyContext";
import type { WriteLeaseStatus } from "../../types/desktopApi";
import { ReadOnlyBadge } from "./ReadOnlyBadge";

// Owner, 23 Dec 2026: "the read only message bar is too annoying, it should be just a badge right next to the
// notification bell, and by hovering it shows the details, for every page".

const elsewhere = (domain: LeaseDomain, holder: string): WriteLeaseStatus => ({ domain, canWrite: false, reason: "HELD_ELSEWHERE", holderLabel: holder });
const here: WriteLeaseStatus = { domain: LEASE_DOMAIN.SALARIES, canWrite: true, reason: null, holderLabel: null };

/** A header with the badge, and a page under it that can show or drop its notices. */
const Screen: React.FC<{ statuses: WriteLeaseStatus[] }> = ({ statuses }) => {
  const [shown, setShown] = useState(true);
  return (
    <ReadOnlyProvider>
      <header><ReadOnlyBadge /></header>
      <button type="button" onClick={() => setShown(false)}>Leave page</button>
      {shown ? statuses.map((status, index) => <ReadOnlyNotice key={index} status={status} />) : null}
    </ReadOnlyProvider>
  );
};

describe("The read-only badge beside the bell", () => {
  it("replaces the bar: a small Read only badge, its reasons on hover", async () => {
    render(<Screen statuses={[elsewhere(LEASE_DOMAIN.SALARIES, "PC1 - SALARIES")]} />);
    expect(screen.queryByTestId("read-only-notice")).toBeNull();
    const badge = await screen.findByRole("button", { name: "Read only on this computer. Show why" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId("read-only-badge"));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/PC1 - SALARIES/);
    expect(badge).toHaveAttribute("aria-expanded", "true");
    fireEvent.mouseLeave(screen.getByTestId("read-only-badge"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens on focus and on a tap (a touch screen has no hover), and Escape closes it", async () => {
    render(<Screen statuses={[elsewhere(LEASE_DOMAIN.SALARIES, "PC1 - SALARIES")]} />);
    const badge = await screen.findByRole("button", { name: "Read only on this computer. Show why" });
    act(() => badge.focus());
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(badge, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(badge);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
  });

  it("lists each distinct reason once, and is gone with the page that gave them", async () => {
    render(<Screen statuses={[elsewhere(LEASE_DOMAIN.SALARIES, "PC1 - SALARIES"), elsewhere(LEASE_DOMAIN.SALARIES, "PC1 - SALARIES"), elsewhere(LEASE_DOMAIN.PARTIES, "PC4 - PARTIES")]} />);
    fireEvent.mouseEnter(await screen.findByTestId("read-only-badge"));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Leave page" }));
    expect(screen.queryByTestId("read-only-badge")).toBeNull();
  });

  it("shows nothing where this computer may write", () => {
    render(<Screen statuses={[here]} />);
    expect(screen.queryByTestId("read-only-badge")).toBeNull();
    expect(screen.queryByTestId("read-only-notice")).toBeNull();
  });

  it("outside the app (a screen shown on its own) the notice still says it in its bar", () => {
    render(<ReadOnlyNotice status={elsewhere(LEASE_DOMAIN.SALARIES, "PC1 - SALARIES")} />);
    expect(screen.getByTestId("read-only-notice")).toHaveTextContent(/PC1 - SALARIES/);
  });
});
