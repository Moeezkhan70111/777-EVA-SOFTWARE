import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { ColourToolsMenu } from "./ColourToolsMenu";

// Owner, 26 Dec 2026: New, Rename and Remove colour folded into one "Colours" button in the article's bar.

describe("ColourToolsMenu", () => {
  it("shows only the Colours button until clicked, then all three, and closes on a click elsewhere", () => {
    Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api: {} }, configurable: true });
    render(
      <div>
        <p>elsewhere</p>
        <ColourToolsMenu article="SK6" colours={["RED", "BLUE"]} onChanged={vi.fn()} />
      </div>
    );
    const toggle = screen.getByRole("button", { name: copy.gatepass.colourTools });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: copy.gatepass.colourTools })).not.toBeInTheDocument();

    fireEvent.click(toggle);
    const panel = screen.getByRole("group", { name: copy.gatepass.colourTools });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(panel.querySelectorAll("button")).toHaveLength(3);

    fireEvent.mouseDown(screen.getByText("elsewhere"));
    expect(screen.queryByRole("group", { name: copy.gatepass.colourTools })).not.toBeInTheDocument();

    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("group", { name: copy.gatepass.colourTools })).not.toBeInTheDocument();
  });
});
