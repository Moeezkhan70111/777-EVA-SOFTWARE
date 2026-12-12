import { afterEach, describe, expect, it, vi } from "vitest";
import { openPrintDocumentAsync, urduFontFaceCss } from "./print";

// A print-out is its own window: it gets the app's bundled Nastaliq by copying the app's @font-face rules (26 Nov 2026).

afterEach(() => { document.head.innerHTML = ""; });

describe("urduFontFaceCss", () => {
  it("copies only the Urdu font's @font-face rules from the app's stylesheet", () => {
    const style = document.createElement("style");
    style.textContent = `@font-face { font-family: 'Noto Nastaliq Urdu'; font-weight: 400; src: url(data:font/woff2;base64,AAAA) format('woff2'); }
      @font-face { font-family: 'Inter'; src: url(inter.woff2); }
      .x { color: red; }`;
    document.head.appendChild(style);
    const css = urduFontFaceCss();
    expect(css).toContain("Noto Nastaliq Urdu");
    expect(css).toContain("data:font/woff2;base64,AAAA");
    expect(css).not.toContain("Inter");
    expect(css).not.toContain(".x");
  });

  it("is empty when the app has no Urdu font loaded, so the print-out falls back as before", () => {
    expect(urduFontFaceCss()).toBe("");
  });
});

// Cash voucher (owner, 9 Dec 2026): one click on Print shows the print preview; the window closes with the dialog.
describe("openPrintDocumentAsync printAtOnce", () => {
  const fakePopup = () => {
    const listeners: Record<string, () => void> = {};
    return {
      listeners,
      print: vi.fn(),
      close: vi.fn(),
      addEventListener: (name: string, fn: () => void) => { listeners[name] = fn; },
      document: { readyState: "complete", write: vi.fn(), close: vi.fn() },
    };
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it("opens the print dialog once the document is in, and closes the window after it", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    expect(openPrintDocumentAsync(Promise.resolve("<p>voucher</p>"), { printAtOnce: true })).toBe(true);
    await Promise.resolve();
    expect(popup.document.write).toHaveBeenCalledWith("<p>voucher</p>");
    expect(popup.print).toHaveBeenCalledTimes(1);
    popup.listeners.afterprint?.();
    expect(popup.close).toHaveBeenCalledTimes(1);
  });

  it("leaves other print-outs waiting for their own button", async () => {
    const popup = fakePopup();
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    openPrintDocumentAsync(Promise.resolve("<p>report</p>"));
    await Promise.resolve();
    expect(popup.print).not.toHaveBeenCalled();
  });
});
