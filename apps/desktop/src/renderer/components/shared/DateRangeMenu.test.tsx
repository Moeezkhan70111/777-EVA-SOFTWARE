import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { shiftIsoDate, toIsoDate } from "../../utils/dates";
import { DateRangeMenu } from "./DateRangeMenu";

const text = copy.dateRange;

describe("DateRangeMenu", () => {
  it("reads the range in words, offers the usual ranges, picks one and closes", () => {
    const onChange = vi.fn();
    render(<DateRangeMenu value={{ from: "", to: "" }} onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: `${text.label}: ${text.all}` });
    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: text.all })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: text.yesterday }));
    const yesterday = shiftIsoDate(toIsoDate(), -1);
    expect(onChange).toHaveBeenCalledWith({ from: yesterday, to: yesterday });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("a range that is no preset reads as Custom range with its dates; Escape closes", () => {
    render(<DateRangeMenu value={{ from: "2026-12-02", to: "2026-12-09" }} onChange={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: new RegExp(`^${text.label}: ${text.custom}, `) });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
