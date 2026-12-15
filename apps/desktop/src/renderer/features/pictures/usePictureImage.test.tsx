import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Owner, 14 Dec 2026: "i have clicked colors but it shows me with rate". Moving to another picture must never hand out
// the last picture's file as the new one's, or its background cut-out is made from the wrong picture.

const answers = new Map<string, (value: { accepted: true; value: string }) => void>();
const api = {
  getPictureImage: vi.fn((id: string) => new Promise((resolve) => { answers.set(id, resolve); })),
};
vi.mock("../../hooks/useDesktopApi", () => ({ useDesktopApi: () => api }));
vi.mock("../../hooks/useDataChanged", () => ({ useDataChanged: () => undefined }));

const { usePictureImage } = await import("./usePictures");

describe("usePictureImage", () => {
  it("answers nothing for a new picture until its own file comes, never the last picture's", async () => {
    const { result, rerender } = renderHook(({ id }) => usePictureImage(id, "full"), { initialProps: { id: "rate" } });
    await act(async () => { answers.get("rate")?.({ accepted: true, value: "data:rate" }); });
    expect(result.current.src).toBe("data:rate");

    rerender({ id: "colors" });
    expect(result.current.src).toBeNull();
    await act(async () => { answers.get("colors")?.({ accepted: true, value: "data:colors" }); });
    expect(result.current.src).toBe("data:colors");
  });
});
