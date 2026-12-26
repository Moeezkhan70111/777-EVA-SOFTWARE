import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { copy } from "../../config/copy";
import { SummarySplit } from "./SummarySplit";

// Owner, 26 Dec 2026: the Gatepass summary can be dragged wider or narrower, and hidden behind an arrow.

describe("SummarySplit", () => {
  afterEach(() => window.localStorage.clear());

  it("hides the summary behind an arrow, shows the total on its tab, brings it back, and remembers the choice", () => {
    const view = render(<SummarySplit main={<p>work</p>} summary={<p>the summary</p>} total="85" />);
    expect(screen.getByText("the summary")).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: copy.gatepass.resizeSummary })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: copy.gatepass.hideSummary }));
    expect(screen.queryByText("the summary")).not.toBeInTheDocument();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(screen.getByTestId("gatepass-summary-show")).toHaveTextContent("85");

    view.unmount();
    render(<SummarySplit main={<p>work</p>} summary={<p>the summary</p>} total="85" />);
    expect(screen.queryByText("the summary")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: copy.gatepass.showSummary }));
    expect(screen.getByText("the summary")).toBeInTheDocument();
    expect(screen.getByText("work")).toBeInTheDocument();
  });
});
