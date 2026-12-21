import React, { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProgressButton, useProgress } from "./ProgressButton";

const Harness: React.FC<{ ok: boolean; after: () => void }> = ({ ok, after }) => {
  const progress = useProgress();
  return <ProgressButton state={progress.state} idleLabel="Save" busyLabel="Saving…" doneLabel="Saved" onClick={() => void progress.run(async () => ok, after)} />;
};

describe("ProgressButton", () => {
  it("goes saving, saved, then idle and moves on, even under StrictMode's double mount", async () => {
    const after = vi.fn();
    render(<StrictMode><Harness ok after={after} /></StrictMode>);
    await act(async () => { fireEvent.click(screen.getByRole("button")); });
    expect(screen.getByRole("button")).toHaveTextContent("Saved");
    await waitFor(() => expect(after).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(screen.getByRole("button")).toHaveTextContent("Save");
    expect(screen.getByRole("button")).toBeEnabled();
  });

  it("goes back to idle when the job fails, without moving on", async () => {
    const after = vi.fn();
    render(<StrictMode><Harness ok={false} after={after} /></StrictMode>);
    await act(async () => { fireEvent.click(screen.getByRole("button")); });
    expect(screen.getByRole("button")).toHaveTextContent("Save");
    expect(after).not.toHaveBeenCalled();
  });
});
