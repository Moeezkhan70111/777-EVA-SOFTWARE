import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StorePrintButton } from "./StorePrintButton";

// Owner, 24 Dec 2026: "add states in print receipts button, in every one in store: three states, pressed, process,
// success/completed".

const deferred = () => {
  let resolve: (value: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((done) => { resolve = done; });
  return { promise, resolve };
};

describe("StorePrintButton", () => {
  it("says Printing… while it prints, takes no second press, then Printed once the slip printer took it", async () => {
    const job = deferred();
    const onPrint = vi.fn(() => job.promise);
    render(<StorePrintButton onPrint={onPrint} label="Print receipt" />);
    const button = screen.getByRole("button", { name: "Print receipt" });
    fireEvent.click(button);
    expect(button).toHaveTextContent("Printing…");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(onPrint).toHaveBeenCalledTimes(1);
    await act(async () => job.resolve(true));
    expect(button).toHaveTextContent("Printed");
    expect(button.className).toContain("pb--done");
    expect(await screen.findByRole("button", { name: "Print receipt" }, { timeout: 2000 })).toBeEnabled();
  });

  it("goes back to its label when the slip did not reach the printer", async () => {
    render(<StorePrintButton onPrint={async () => false} label="Print slip" />);
    fireEvent.click(screen.getByRole("button", { name: "Print slip" }));
    expect(await screen.findByRole("button", { name: "Print slip" })).toBeEnabled();
    expect(screen.queryByText("Printed")).toBeNull();
  });
});
