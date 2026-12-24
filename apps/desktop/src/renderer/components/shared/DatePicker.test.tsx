import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { copy } from "../../config/copy";
import { addMonthsIso, monthGridIso } from "../../utils/calendar";
import { DatePicker } from "./DatePicker";

const Harness: React.FC<{ start: string; max?: string }> = ({ start, max }) => {
  const [value, setValue] = useState(start);
  return <><DatePicker id="d" label="Date" value={value} max={max} onChange={setValue} /><output data-testid="value">{value}</output></>;
};

describe("calendar arithmetic", () => {
  it("starts the month's six weeks on a Monday and holds a month's last day", () => {
    const grid = monthGridIso("2026-12-19");
    expect([grid[0], grid[1], grid.length]).toEqual(["2026-11-30", "2026-12-01", 42]);
    expect(addMonthsIso("2027-01-31", 1)).toBe("2027-02-28");
  });
});

describe("DatePicker", () => {
  it("opens on the chosen day, moves with the arrows and a page key, picks with Enter and gives the focus back", () => {
    render(<Harness start="2026-12-19" />);
    const trigger = screen.getByLabelText("Date");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog")).toHaveTextContent("December 2026");
    const picked = screen.getByRole("button", { pressed: true });
    expect(picked).toHaveFocus();
    fireEvent.keyDown(picked, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement as Element, { key: "PageDown" });
    expect(screen.getByRole("dialog")).toHaveTextContent("January 2027");
    fireEvent.click(document.activeElement as Element);
    expect(screen.getByTestId("value")).toHaveTextContent("2027-01-20");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("closes on Escape unchanged, and refuses a day after max", () => {
    render(<Harness start="2026-12-19" max="2026-12-19" />);
    fireEvent.click(screen.getByLabelText("Date"));
    expect(screen.getByRole("button", { name: /20 December 2026/ })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("button", { pressed: true }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("value")).toHaveTextContent("2026-12-19");
    expect(copy.datePicker.today).toBe("Today");
  });

  // Owner, 24 Dec 2026: "if anyone wants to choose previous years the arrow buttons are too much time taking, make it
  // something like iOS".
  it("jumps years away on the month and year wheels from the title, then picks a day there", () => {
    render(<Harness start="2026-12-19" />);
    fireEvent.click(screen.getByLabelText("Date"));
    const title = screen.getByRole("button", { name: "December 2026" });
    expect(title).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(title);
    const months = screen.getByRole("listbox", { name: "Month" });
    const years = screen.getByRole("listbox", { name: "Year" });
    expect(months).toHaveFocus();
    expect(within(years).getByRole("option", { selected: true })).toHaveTextContent("2026");
    expect(within(years).getByRole("option", { name: "1946" })).toBeInTheDocument();
    fireEvent.click(within(years).getByRole("option", { name: "1998" }));
    fireEvent.click(within(months).getByRole("option", { name: "March" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("March 1998");
    // The keys move a wheel: Down a month, Page Up five years.
    fireEvent.keyDown(months, { key: "ArrowDown" });
    fireEvent.keyDown(years, { key: "PageUp" });
    expect(screen.getByRole("dialog")).toHaveTextContent("April 1993");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /19 April 1993/ }));
    expect(screen.getByTestId("value")).toHaveTextContent("1993-04-19");
  });

  it("goes back to the days on Escape without closing, and keeps the years inside min and max", () => {
    render(<Harness start="2026-12-19" max="2026-12-19" />);
    fireEvent.click(screen.getByLabelText("Date"));
    fireEvent.click(screen.getByRole("button", { name: "December 2026" }));
    const years = screen.getByRole("listbox", { name: "Year" });
    expect(within(years).queryByRole("option", { name: "2027" })).toBeNull();
    fireEvent.keyDown(years, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { pressed: true })).toHaveFocus();
  });
});
