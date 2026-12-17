import React, { useCallback, useEffect, useState } from "react";
import { fromPaisa } from "@erp/domain";
import { KpiCard } from "../../components/dashboard/KpiCard";
import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { DATA_KIND } from "../../../shared/dataChange";

// WORTH AT SHOWROOM (docs/65 decisions): what the showroom holds now at the Product List's rates, for the owner on a
// factory computer. Nothing is owed: it is a figure to watch, not a balance. The main process works it out
// (packages/data showroomWorth); an article and size with no rate is left out and said so.

const text = copy.cartonStock;
const CHANGES = [DATA_KIND.CARTONS, DATA_KIND.PRODUCTS] as const;

interface Worth {
  worthPaisa: number;
  unpricedCartons: number;
}

type WorthState = { status: "loading" } | { status: "error"; reason: string } | { status: "ready"; worth: Worth };

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

/** The main process's answer, checked (R25). */
const readWorth = (reply: unknown): WorthState => {
  if (typeof reply !== "object" || reply === null) return { status: "error", reason: text.worthFailed };
  const { accepted, worth, reason } = reply as Record<string, unknown>;
  if (accepted !== true || typeof worth !== "object" || worth === null) return { status: "error", reason: typeof reason === "string" ? reason : text.worthFailed };
  const { worthPaisa, unpricedCartons } = worth as Record<string, unknown>;
  return isCount(worthPaisa) && isCount(unpricedCartons) ? { status: "ready", worth: { worthPaisa, unpricedCartons } } : { status: "error", reason: text.worthFailed };
};

const subLine = (state: WorthState): string => {
  if (state.status === "error") return state.reason;
  if (state.status === "loading" || state.worth.unpricedCartons === 0) return text.worthSub;
  return text.worthSubUnpriced(state.worth.unpricedCartons);
};

export const ShowroomWorthCard: React.FC = () => {
  const api = useDesktopApi();
  const [state, setState] = useState<WorthState>({ status: "loading" });
  const reload = useCallback(async () => setState(readWorth(await api.getShowroomWorth().catch(() => null))), [api]);
  useEffect(() => void reload(), [reload]);
  useDataChanged(CHANGES, () => void reload());
  const value = state.status === "ready" ? `Rs ${formatWholeMoney(fromPaisa(state.worth.worthPaisa))}` : state.status === "loading" ? "…" : "—";
  return <KpiCard className="cs-summary" label={text.worthLabel} value={value} sub={subLine(state)} tone={state.status === "error" ? "warn" : "default"} />;
};
