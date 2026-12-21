import React, { useCallback, useEffect, useRef, useState } from "react";

// THE BUTTON THAT DOES A JOB (owner, 19 Dec 2026: "quick, but three states: pressed, process, complete with a good
// animation"). Pressed: it sinks under the finger. Working: a small ring turns beside the working words and the button
// takes no second press. Done: it turns green, a tick draws itself and it says so, for DONE_MS, before the screen moves
// on. The words of every state are the caller's (copy.ts); the state is spoken through aria-live (R18). With reduced
// motion nothing turns or draws, and the done state is shorter.

export type ProgressState = "idle" | "busy" | "done";

export const DONE_MS = 650;
const DONE_MS_STILL = 250;

interface ProgressButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  state: ProgressState;
  idleLabel: React.ReactNode;
  busyLabel: React.ReactNode;
  doneLabel: React.ReactNode;
}

export const ProgressButton: React.FC<ProgressButtonProps> = ({ state, idleLabel, busyLabel, doneLabel, className, disabled, ...rest }) => (
  <button type="button" {...rest} className={`${className ?? "btn btn-primary"} pb pb--${state}`} disabled={disabled || state !== "idle"}
    aria-busy={state === "busy"}>
    <span className="pb-mark" aria-hidden="true">
      {state === "busy" && <span className="pb-ring" />}
      {state === "done" && <svg className="pb-tick" viewBox="0 0 20 20"><path d="M4.5 10.5l3.6 3.6L15.5 6.5" /></svg>}
    </span>
    <span className="pb-label" aria-live="polite">{state === "busy" ? busyLabel : state === "done" ? doneLabel : idleLabel}</span>
  </button>
);

const stillMotion = (): boolean => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Runs a job behind a ProgressButton. `run(job)`: busy while the job runs; when it reports true, done for a moment and
 * then `after` (where the screen moves on); when false, back to idle so it can be pressed again.
 */
export const useProgress = () => {
  const [state, setState] = useState<ProgressState>("idle");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // set again on every mount: React mounts twice in development
    return () => { alive.current = false; };
  }, []);
  const run = useCallback(async (job: () => Promise<boolean>, after?: () => void) => {
    setState("busy");
    let ok = false;
    try {
      ok = await job();
    } finally {
      if (!ok && alive.current) setState("idle");
    }
    if (!ok || !alive.current) return;
    setState("done");
    await new Promise((resolve) => setTimeout(resolve, stillMotion() ? DONE_MS_STILL : DONE_MS));
    if (!alive.current) return;
    setState("idle");
    after?.();
  }, []);
  return { state, run };
};
