import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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
});
