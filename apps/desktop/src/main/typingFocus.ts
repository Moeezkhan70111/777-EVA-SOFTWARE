import type { BrowserWindow } from "electron";

// KEEP THE PAGE TYPABLE (owner, 20 Dec 2026: "sometimes it does not let me enter anything; I have to reload"). On
// Windows, Electron can hand the window back without giving the page its keyboard: after a native confirm() / alert()
// box closes, after a hidden print or PDF window is destroyed, after a Save dialog. Fields then take clicks but no
// typing until a reload. Two cures, both only ever inside this window, never stealing the screen from another program:
//   - whenever the window gets the focus back, the page gets the keyboard back;
//   - after a print or PDF job, if the window is the one in front, its page gets the keyboard back.

/** Wires the main window so every return of focus also returns the keyboard to the page. */
export const keepTypingFocus = (window: BrowserWindow): void => {
  window.on("focus", () => {
    if (!window.isDestroyed()) window.webContents.focus();
  });
};

/** After a hidden helper window is gone: gives the keyboard back to the page that asked, if its window is in front. */
export const giveTypingBack = (owner: BrowserWindow | null | undefined): void => {
  if (owner && !owner.isDestroyed() && owner.isFocused()) owner.webContents.focus();
};

