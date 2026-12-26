import React, { useRef, useState } from "react";
import { SplitHandle, splitWidth, useSplitFraction } from "../../components/shared/SplitHandle";
import { copy } from "../../config/copy";

// THE GATEPASS WORKSPACE with its summary on the right (owner, 26 Dec 2026): a divider to drag the summary wider or
// narrower (the shared SplitHandle, remembered on this computer), and an arrow to hide it. Hidden, a slim tab on the
// right edge shows the total and brings it back. Both are a per-computer convenience: nothing depends on them.

const WIDTH = { min: 0.18, max: 0.5, default: 0.26, minPx: 260, workMinPx: 480 };
const WIDTH_KEY = "erp_gatepass_summary_width";
const HIDDEN_KEY = "erp_gatepass_summary_hidden";
const text = copy.gatepass;

const readHidden = (): boolean => {
  try {
    return window.localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
};

const Chevron: React.FC<{ pointing: "left" | "right" }> = ({ pointing }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d={pointing === "left" ? "M12 5l-5 5 5 5" : "M8 5l5 5-5 5"} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

interface SummarySplitProps {
  main: React.ReactNode;
  summary: React.ReactNode;
  /** The gatepass total in dozens, shown on the tab while the summary is hidden. */
  total: string;
}

export const SummarySplit: React.FC<SummarySplitProps> = ({ main, summary, total }) => {
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [fraction, setFraction] = useSplitFraction(WIDTH_KEY, WIDTH.min, WIDTH.max);
  const [hidden, setHidden] = useState(readHidden);

  const choose = (next: boolean) => {
    setHidden(next);
    try {
      window.localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
    } catch {
      // Storage refused: it holds for this visit only.
    }
  };

  const style = fraction === null ? undefined : ({ ["--gp-summary-width"]: splitWidth(fraction, WIDTH.minPx, WIDTH.workMinPx) } as React.CSSProperties);

  return (
    <div ref={workspaceRef} className={`gp-workspace gp-workspace--split${hidden ? " is-summary-hidden" : ""}`} style={style}>
      {main}
      {hidden ? (
        <button type="button" className="gp-summary-tab" onClick={() => choose(false)} aria-label={text.showSummary} title={text.showSummary} data-testid="gatepass-summary-show">
          <Chevron pointing="left" />
          <span className="gp-summary-tab-label">{text.summaryTitle}</span>
          <strong className="gp-summary-tab-total">{total}</strong>
        </button>
      ) : (
        <>
          <SplitHandle label={text.resizeSummary} containerRef={workspaceRef} fraction={fraction} defaultFraction={WIDTH.default}
            min={WIDTH.min} max={WIDTH.max} onChange={setFraction} className="gp-summary-split" />
          <div className="gp-summary-slot">
            <button type="button" className="gp-summary-hide" onClick={() => choose(true)} aria-label={text.hideSummary} title={text.hideSummary} data-testid="gatepass-summary-hide">
              <Chevron pointing="right" />
            </button>
            {summary}
          </div>
        </>
      )}
    </div>
  );
};
