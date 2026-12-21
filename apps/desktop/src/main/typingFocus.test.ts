import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import { giveTypingBack, keepTypingFocus } from "./typingFocus";

const fakeWindow = (focused: boolean) => {
  const handlers: Record<string, () => void> = {};
  const focus = vi.fn();
  const window = { on: (name: string, handler: () => void) => { handlers[name] = handler; }, isDestroyed: () => false, isFocused: () => focused, webContents: { focus } };
  return { window: window as unknown as BrowserWindow, focus, handlers };
};

describe("typing focus", () => {
  it("gives the page the keyboard every time the window gets the focus back", () => {
    const { window, focus, handlers } = fakeWindow(true);
    keepTypingFocus(window);
    handlers.focus();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("after a print, gives the keyboard back only when the window is in front", () => {
    const front = fakeWindow(true);
    const behind = fakeWindow(false);
    giveTypingBack(front.window);
    giveTypingBack(behind.window);
    giveTypingBack(null);
    expect([front.focus.mock.calls.length, behind.focus.mock.calls.length]).toEqual([1, 0]);
  });
});
