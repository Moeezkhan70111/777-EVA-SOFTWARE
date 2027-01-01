// ONE HIDDEN PRINT WINDOW, KEPT (owner, 24 Dec 2026: "prints are taking too long, 4-5 seconds just to send to the
// printer; max should be 1-2 seconds").
//
// Every print used to open a new hidden window, which starts a new Chromium renderer process, then threw it away. On
// this laptop that is ~200 ms against ~25 ms to load the next document into a window already open, and the store PCs are
// slower. So one window is made a moment after start-up (warm), every print loads its document into it, and it stays.
//
//   ONE JOB AT A TIME   prints queue (use): two documents can never share the window.
//   A BROKEN WINDOW     a failed or crashed job throws it away (discard); the next job makes a fresh one.
//   NEVER HOLDS THE APP OPEN   a hidden window counts as a window, so app.on("window-all-closed") would never fire
//                       while it lived. When the last OTHER window closes, it is destroyed too, and the app quits as
//                       it always did.

import { app, BrowserWindow } from "electron";

export interface PrintWindowPool {
  /** Makes the window now, so the first print does not wait for it. */
  warm(): void;
  /** Runs `job` in the kept window, after any job before it. */
  use<T>(job: (window: BrowserWindow) => Promise<T>): Promise<T>;
  /** Throws the window away: the next job makes a fresh one. */
  discard(): void;
}

const makePrintWindow = (): BrowserWindow => new BrowserWindow({ show: false, webPreferences: { sandbox: true } });

export function createPrintWindowPool(make: () => BrowserWindow = makePrintWindow): PrintWindowPool {
  let kept: BrowserWindow | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const others = (): BrowserWindow[] => BrowserWindow.getAllWindows().filter((window) => window !== kept && !window.isDestroyed());
  const discard = (): void => {
    if (kept && !kept.isDestroyed()) kept.destroy();
    kept = null;
  };
  const ready = (): BrowserWindow => {
    if (!kept || kept.isDestroyed() || kept.webContents.isCrashed()) {
      discard();
      kept = make();
      kept.on("closed", () => { kept = null; });
    }
    return kept;
  };

  // The last other window closing takes the print window with it, so window-all-closed (and the quit) still happens.
  // Windows already open are watched as well as those opened later.
  const watch = (window: BrowserWindow): void => {
    window.on("closed", () => {
      if (window !== kept && others().length === 0) discard();
    });
  };
  BrowserWindow.getAllWindows().forEach(watch);
  app.on("browser-window-created", (_event, window) => { if (window !== kept) watch(window); });

  return {
    warm: () => { if (others().length > 0) ready(); },
    use: <T>(job: (window: BrowserWindow) => Promise<T>): Promise<T> => {
      const run = queue.then(() => job(ready()));
      queue = run.catch(() => undefined);
      return run;
    },
    discard,
  };
}
