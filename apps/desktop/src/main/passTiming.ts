// MEASURING, NOT CHANGING (22 Dec 2026): the ERP was reported slow and jittery, and the sync pass is a
// suspect because its database work is synchronous on the main process, the same thread that answers
// every screen. Before anything about the pass is changed, the store PCs say how long it takes.
//
//   * PassTimer      times each step of one sync pass. A synchronous step's time is time the main
//                    thread was held; an async step's time includes waiting on the network, so the two
//                    are kept apart in the line.
//   * watchMainThread samples how late the main thread runs its timers (Node's event-loop delay). A late
//                    timer is a screen waiting on an answer, whatever held the thread.
//
// Both write to app.log only when something was slow, because app.log is never rotated.

import { monitorEventLoopDelay, performance } from "node:perf_hooks";

/** A pass whose synchronous steps held the thread at least this long is logged. */
export const PASS_BLOCKING_LOG_MS = 100;
/** A minute in which the main thread ran a timer at least this late is logged. */
export const MAIN_THREAD_STALL_LOG_MS = 100;
const MAIN_THREAD_WINDOW_MS = 60_000;

interface StepTime {
  ms: number;
  count: number;
}

export interface PassTimer {
  /** Times a synchronous step: all of its time held the main thread. */
  step<T>(name: string, run: () => T): T;
  /** Times an async step: its time includes waiting on the network. */
  stepAsync<T>(name: string, run: () => Promise<T>): Promise<T>;
  /** The line for app.log, or null when the pass held the thread less than PASS_BLOCKING_LOG_MS. */
  summary(): string | null;
}

const add = (steps: Map<string, StepTime>, name: string, ms: number) => {
  const seen = steps.get(name) ?? { ms: 0, count: 0 };
  steps.set(name, { ms: seen.ms + ms, count: seen.count + 1 });
};

const describe = (steps: Map<string, StepTime>): string =>
  [...steps.entries()]
    .sort((a, b) => b[1].ms - a[1].ms)
    .map(([name, time]) => `${name} ${String(Math.round(time.ms))} ms${time.count > 1 ? ` (x${String(time.count)})` : ""}`)
    .join(", ");

const total = (steps: Map<string, StepTime>): number => [...steps.values()].reduce((sum, time) => sum + time.ms, 0);

export function createPassTimer(now: () => number = () => performance.now()): PassTimer {
  const started = now();
  const blocking = new Map<string, StepTime>();
  const waiting = new Map<string, StepTime>();
  return {
    step(name, run) {
      const from = now();
      try {
        return run();
      } finally {
        add(blocking, name, now() - from);
      }
    },
    async stepAsync(name, run) {
      const from = now();
      try {
        return await run();
      } finally {
        add(waiting, name, now() - from);
      }
    },
    summary() {
      const held = total(blocking);
      if (held < PASS_BLOCKING_LOG_MS) return null;
      return (
        `Sync pass timing: main thread held ${String(Math.round(held))} ms by ${describe(blocking)}; ` +
        `with network: ${describe(waiting) || "none"}; whole pass ${String(Math.round(now() - started))} ms.`
      );
    },
  };
}

/** Logs, once a minute and only when it happened, how late the main thread ran. Returns a stop function. */
export function watchMainThread(log: (message: string) => void): () => void {
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const timer = setInterval(() => {
    // The histogram is in nanoseconds; the line is in milliseconds.
    const longestMs = delay.max / 1e6;
    if (longestMs >= MAIN_THREAD_STALL_LOG_MS) {
      log(
        `Main thread held up in the last minute: longest ${String(Math.round(longestMs))} ms, ` +
          `99th percentile ${String(Math.round(delay.percentile(99) / 1e6))} ms. Screens waited this long for answers.`
      );
    }
    delay.reset();
  }, MAIN_THREAD_WINDOW_MS);
  timer.unref?.();
  return () => {
    clearInterval(timer);
    delay.disable();
  };
}
