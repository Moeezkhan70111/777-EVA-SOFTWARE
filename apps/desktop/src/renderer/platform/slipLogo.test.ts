import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Owner, 23 Dec 2026: a store slip came 4-5 s after the press. Every slip carried the full 2089 x 753 logo (about
// 660 KB as text) to print it 40 px tall. The slip's logo is now drawn once at 3x that height and reused; when it
// cannot be drawn, the full logo goes on the slip as before, so a slip never loses its logo.

const FULL = "data:image/png;base64,FULL-LOGO";
const SMALL = "data:image/png;base64,SMALL";

/** An image that loads at the logo's real size the moment its source is set. */
class LoadingImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 2089;
  naturalHeight = 753;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

const load = async () => (await import("./print")).loadSlipLogoDataUrl;
let drawn: Array<{ width: number; height: number }>;

beforeEach(() => {
  vi.resetModules();
  drawn = [];
  // The bundled logo, as the app reads it: fetched, then read as a data URL.
  vi.stubGlobal("fetch", vi.fn(async () => ({ blob: async () => new Blob(["png"], { type: "image/png" }) })));
  vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (this: FileReader) {
    Object.defineProperty(this, "result", { value: FULL, configurable: true });
    queueMicrotask(() => this.onloadend?.(new ProgressEvent("loadend") as ProgressEvent<FileReader>));
  });
  vi.stubGlobal("Image", LoadingImage);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const canvas = this;
    return { drawImage: () => drawn.push({ width: canvas.width, height: canvas.height }) } as unknown as CanvasRenderingContext2D;
  });
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(SMALL);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the store slip's logo", () => {
  it("is drawn at three times the 40 px it prints at, keeping its shape", async () => {
    const loadSlipLogoDataUrl = await load();
    expect(await loadSlipLogoDataUrl()).toBe(SMALL);
    expect(drawn).toEqual([{ width: 333, height: 120 }]);
  });

  it("is made once and reused by every later slip", async () => {
    const loadSlipLogoDataUrl = await load();
    await loadSlipLogoDataUrl();
    await loadSlipLogoDataUrl();
    await loadSlipLogoDataUrl();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(drawn).toHaveLength(1);
  });

  it("goes on the slip in full when this computer cannot draw it", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const loadSlipLogoDataUrl = await load();
    expect(await loadSlipLogoDataUrl()).toBe(FULL);
  });

  it("goes on the slip in full when the image will not load, rather than holding the slip up", async () => {
    class BrokenImage extends LoadingImage {
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal("Image", BrokenImage);
    const loadSlipLogoDataUrl = await load();
    expect(await loadSlipLogoDataUrl()).toBe(FULL);
  });

  it("is tried again at the next slip when the logo could not be read at all", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("missing"));
    const loadSlipLogoDataUrl = await load();
    expect(await loadSlipLogoDataUrl()).toBe("");
    expect(await loadSlipLogoDataUrl()).toBe(SMALL);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
