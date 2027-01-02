import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MaterialRename } from "./MaterialRename";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";

// Renaming a material (owner, 2 Jan 2027): every material but one with QR labels; the answers edited one by one, the new
// name shown before saving, the data layer's answer said as it comes.

const attributes = [
  { field_key: "article", label: "ARTICLE", field_type: "TEXT", text_value: "FAST" },
  { field_key: "colour", label: "COLOUR", field_type: "TEXT", text_value: "BALCK" },
];

function setup(hasLabels: boolean) {
  const api = { renameInventoryItem: vi.fn(async () => ({ accepted: true, displayName: "CHEMICAL — FAST — BLACK" })) };
  Object.defineProperty(window, "desktop", { value: { versions: {}, api }, configurable: true });
  const onRenamed = vi.fn();
  render(
    <NotificationsProvider>
      <MaterialRename itemId="item-1" displayName="CHEMICAL — FAST — BALCK" attributes={attributes} hasLabels={hasLabels} onRenamed={onRenamed} />
    </NotificationsProvider>,
  );
  return { api, onRenamed };
}

describe("MaterialRename", () => {
  it("offers no edit for a material with QR labels, and says why", () => {
    setup(true);
    expect(screen.queryByRole("button", { name: /edit the name/i })).not.toBeInTheDocument();
    expect(screen.getByText(copy.materialRename.locked)).toBeInTheDocument();
  });

  it("edits the answers, shows the new name, and saves it", async () => {
    const { api, onRenamed } = setup(false);
    await userEvent.click(screen.getByRole("button", { name: copy.materialRename.editFor("CHEMICAL — FAST — BALCK") }));
    const colour = screen.getByLabelText("COLOUR");
    await userEvent.clear(colour);
    await userEvent.type(colour, "black");
    expect(screen.getByText("CHEMICAL — FAST — BLACK")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: copy.materialRename.save }));
    await waitFor(() => expect(onRenamed).toHaveBeenCalled());
    expect(api.renameInventoryItem).toHaveBeenCalledWith("item-1", { article: "FAST", colour: "black" });
  });
});
