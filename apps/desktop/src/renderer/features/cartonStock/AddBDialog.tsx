import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Modal } from "../../components/shared/Modal";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { GatepassStockRow } from "../../types/desktopApi";
import { SearchSelect } from "../gatepass/SearchSelect";
import { bArticleOptions, type BStockRow } from "./bStockData";

// ADD B (owner, 29 Dec 2026): B maal comes in by hand, dozens of one article + size, or goes out to correct the count,
// always with a reason. The main process checks every rule again (adjustBStock in @erp/data) and records it once per
// press: the request id is made when the dialog opens, so a second press of Save is the same entry.

const text = copy.cartonStock.b;
type Direction = "IN" | "OUT";

/** What is wrong with the form, or null when it can be saved. Half dozens are whole cartons. */
const formProblem = (variantId: string, dozens: number, reason: string): string | null => {
  if (!variantId) return text.addNeedsArticle;
  if (!(dozens > 0) || !Number.isInteger(dozens * 2)) return text.addNeedsDozens;
  if (!reason.trim()) return text.addNeedsReason;
  return null;
};

const useArticleRows = (token: string) => {
  const api = useDesktopApi();
  const [rows, setRows] = useState<GatepassStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void api.listGatepassStoreStock({ token })
      .then((reply) => { if (!cancelled) { if (reply.accepted) setRows(reply.rows); else setFailed(true); } })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [api, token]);
  return { rows, loading, failed };
};

interface AddBDialogProps {
  token: string;
  bRows: readonly BStockRow[];
  onClose: () => void;
  onSaved: () => void;
}

export const AddBDialog: React.FC<AddBDialogProps> = ({ token, bRows, onClose, onSaved }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const articles = useArticleRows(token);
  const options = useMemo(() => bArticleOptions(articles.rows, bRows), [articles.rows, bRows]);
  const requestId = useRef(crypto.randomUUID());
  const [variantId, setVariantId] = useState("");
  const [dozens, setDozens] = useState("");
  const [direction, setDirection] = useState<Direction>("IN");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ids = { dozens: useId(), reason: useId() };

  const save = async () => {
    const amount = Number(dozens);
    const invalid = formProblem(variantId, amount, reason);
    if (invalid) return setProblem(invalid);
    setBusy(true);
    const reply = await api.adjustBStock({ requestId: requestId.current, productVariantId: variantId, dozens: amount, direction, reason: reason.trim() })
      .catch(() => ({ accepted: false, reason: text.addFailed }));
    setBusy(false);
    if (!reply.accepted) return setProblem(reply.reason ?? text.addFailed);
    const label = options.find((option) => option.productVariantId === variantId)?.label ?? "";
    push("success", text.addedTitle, text.added(label, dozens, direction === "OUT"));
    onSaved();
    onClose();
  };

  const footer = (
    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()} data-testid="add-b-save">
      {text.addSave}
    </button>
  );

  return (
    <Modal title={text.addTitle} onClose={onClose} footer={footer} themed className="add-b-dialog">
      <div className="add-b-form" onChange={() => setProblem(null)}>
        <SearchSelect id="add-b-article" label={text.addArticle} placeholder={text.addArticlePlaceholder} options={options} value={variantId}
          onChange={(id) => { setVariantId(id); setProblem(null); }} loading={articles.loading} autoFocus
          emptyText={articles.failed ? text.addLoadFailed : copy.billing.bNoMatch} />
        <div className="add-b-row">
          <label className="b-bill-field" htmlFor={ids.dozens}>
            <span className="b-bill-label">{text.addDozens}</span>
            <input id={ids.dozens} className="form-input" inputMode="decimal" value={dozens} onChange={(event) => setDozens(event.target.value)} />
          </label>
          <div className="b-bill-field" role="group" aria-label={text.addDirection}>
            <span className="b-bill-label">{text.addDirection}</span>
            <div className="add-b-direction">
              {(["IN", "OUT"] as const).map((choice) => (
                <button key={choice} type="button" className={direction === choice ? "btn btn-primary" : "btn btn-secondary"}
                  aria-pressed={direction === choice} onClick={() => setDirection(choice)}>
                  {choice === "IN" ? text.addIn : text.addOut}
                </button>
              ))}
            </div>
          </div>
        </div>
        <label className="b-bill-field" htmlFor={ids.reason}>
          <span className="b-bill-label">{text.addReason}</span>
          <textarea id={ids.reason} className="form-input" rows={2} value={reason} placeholder={text.addReasonPlaceholder}
            onChange={(event) => setReason(event.target.value)} />
        </label>
        {problem ? <p className="add-b-problem" role="alert">⚠ {problem}</p> : null}
      </div>
    </Modal>
  );
};
