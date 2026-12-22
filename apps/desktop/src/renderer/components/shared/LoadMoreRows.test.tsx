import React from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoadMoreRows } from "./LoadMoreRows";
import { useInfiniteCount } from "../../hooks/useInfiniteCount";

// Infinite scroll on the ledgers (owner, 21 Dec 2026): skeleton rows at the end, and the next rows drawn when they
// come into view, until every row is drawn.

let seen: (visible: boolean) => void = () => undefined;

class FakeObserver {
  constructor(private readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void) {}
  observe() { seen = (visible) => this.callback([{ isIntersecting: visible }]); }
  disconnect() { /* nothing held */ }
}

const List: React.FC<{ total: number }> = ({ total }) => {
  const rows = useInfiniteCount(total, "one", 2);
  return (
    <table><tbody>
      {Array.from({ length: rows.count }, (_, index) => <tr key={index}><td>{`row ${index + 1}`}</td></tr>)}
      {rows.hasMore && <LoadMoreRows columns={1} drawn={rows.count} label="Loading more rows…" onMore={rows.more} />}
    </tbody></table>
  );
};

describe("LoadMoreRows", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("draws the next rows as the skeleton comes into view, and goes when all are drawn", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    render(<List total={5} />);
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
    expect(screen.getByTestId("load-more-rows")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading more rows…");

    act(() => seen(true));
    expect(screen.getAllByText(/^row /)).toHaveLength(4);
    act(() => seen(true));
    expect(screen.getAllByText(/^row /)).toHaveLength(5);
    expect(screen.queryByTestId("load-more-rows")).not.toBeInTheDocument();
  });

  it("draws nothing more while the skeleton is out of view", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    render(<List total={5} />);
    act(() => seen(false));
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
  });
});
