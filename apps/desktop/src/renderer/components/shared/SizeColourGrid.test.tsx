import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SizeColourGrid } from "./SizeColourGrid";

// The arrow keys move between the boxes of an article's grid (owner, 21 Dec 2026: "left right up down"), past a cell
// that has no box.

const SIZES = [{ id: "s1", size: "6/9" }, { id: "s2", size: "7/10" }];
const COLOURS = ["BLACK", "NAVY", "RED"];

const showGrid = () =>
  render(
    <SizeColourGrid label="SK6 quantities" sizeHeader="Size" sizes={SIZES} colours={COLOURS} onEnter={() => undefined}
      renderCell={(size, colour, box) => (
        // 6/9 has no NAVY box: the gap the arrows step over.
        <td>{size.id === "s1" && colour === "NAVY" ? null : <input {...box} aria-label={`${colour} ${size.size}`} />}</td>
      )} />
  );

describe("SizeColourGrid arrow keys", () => {
  it("moves left, right, up and down, and steps over a missing box", () => {
    showGrid();
    const start = screen.getByLabelText("BLACK 6/9");
    start.focus();

    fireEvent.keyDown(start, { key: "ArrowRight" });
    expect(screen.getByLabelText("RED 6/9")).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText("RED 6/9"), { key: "ArrowDown" });
    expect(screen.getByLabelText("RED 7/10")).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText("RED 7/10"), { key: "ArrowLeft" });
    expect(screen.getByLabelText("NAVY 7/10")).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText("NAVY 7/10"), { key: "ArrowUp" });
    expect(screen.getByLabelText("NAVY 7/10")).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText("NAVY 7/10"), { key: "ArrowLeft" });
    fireEvent.keyDown(screen.getByLabelText("BLACK 7/10"), { key: "ArrowLeft" });
    expect(screen.getByLabelText("BLACK 7/10")).toHaveFocus();
  });
});
