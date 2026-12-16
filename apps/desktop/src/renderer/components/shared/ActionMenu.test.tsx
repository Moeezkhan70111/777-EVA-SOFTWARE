import "@testing-library/jest-dom/vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionMenu } from "./ActionMenu";

// Escape closes an open menu and goes no further: the app's "Escape goes back" listens on the window, and pressing
// Escape to close a menu took the whole page away with it (Customer Ledger, 24 Nov 2026).

describe("ActionMenu", () => {
  const onWindow = vi.fn();
  afterEach(() => { window.removeEventListener("keydown", onWindow); onWindow.mockReset(); });

  it("closes on Escape without the key reaching the window", () => {
    window.addEventListener("keydown", onWindow);
    render(<ActionMenu label="Download" groups={[{ label: "Ledger", items: [{ id: "x", label: "Download Excel", onSelect: vi.fn() }] }]} />);
    fireEvent.click(screen.getByRole("button", { name: /Download/ }));
    expect(screen.getByRole("menuitem", { name: "Download Excel" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menuitem", { name: "Download Excel" })).toBeNull();
    expect(onWindow).not.toHaveBeenCalled();
  });

  it("lets Escape through when it is closed, so the page's own Escape still works", () => {
    window.addEventListener("keydown", onWindow);
    render(<ActionMenu label="Download" groups={[{ label: "Ledger", items: [{ id: "x", label: "Download Excel", onSelect: vi.fn() }] }]} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onWindow).toHaveBeenCalledTimes(1);
  });

  // 16 Dec 2026: a menu that behaves like one.
  it("puts focus on the first action, moves with the arrows past a disabled one, chooses with Enter, and hands focus back on Escape", () => {
    const chosen = vi.fn();
    render(<ActionMenu label="More" compact groups={[
      { label: "", items: [{ id: "a", label: "Rename", onSelect: vi.fn() }, { id: "b", label: "Off", disabled: true, onSelect: vi.fn() }] },
      { label: "", items: [{ id: "c", label: "Remove image", danger: true, onSelect: chosen }] },
    ]} />);
    const trigger = screen.getByRole("button", { name: "More" });
    fireEvent.click(trigger);
    expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    const remove = screen.getByRole("menuitem", { name: "Remove image" });
    expect(remove).toHaveFocus();
    expect(remove).toHaveClass("is-danger");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "End" });
    fireEvent.click(document.activeElement as HTMLElement);
    expect(chosen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
