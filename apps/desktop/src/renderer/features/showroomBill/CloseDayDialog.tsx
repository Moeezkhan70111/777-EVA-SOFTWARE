import React, { useEffect, useState } from "react";
import { fromPaisa, showroomDrawer, typedRupeesToPaisa } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { Modal } from "../../components/shared/Modal";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useNotifications } from "../../state/NotificationsContext";
import { formatDate, formatDateTime, toIsoDate } from "../../utils/dates";
import { CancelShowroomDialog } from "./CancelShowroomDialog";
import type { ShowroomDay, ShowroomDayClosing } from "./showroomBillReply";
import { useShowroomWrites } from "./useShowroomBills";

// THE DAY CLOSED (owner, 17-18 Dec 2026: "reconcile"): the day's money per method as its payments say (what came in,
// what went back for cancelled bills and reversed payments), the opening cash, the cash the drawer should hold, and the
// cash counted. The difference shows as it is typed, short or over in words (R18). Closed, the day shows who closed it;
// an administrator may reopen it with a reason, the closing kept. The main process keeps every figure.

interface CloseDayDialogProps {
  /** A factory computer reads a day and its closing, never closes or reopens it. */
  readOnly: boolean;
  isAdmin: boolean;
  onClose: () => void;
}

const text = copy.showroomDayClose;
const rs = (paisa: number) => `Rs. ${formatMoney(fromPaisa(paisa))}`;

/** Short, over or matching, in words. */
const differenceText = (paisa: number): string => {
  if (paisa === 0) return text.exact;
  const amount = formatMoney(fromPaisa(Math.abs(paisa)));
  return paisa < 0 ? text.short(amount) : text.over(amount);
};

const MethodTable: React.FC<{ day: ShowroomDay }> = ({ day }) => (
  <table className="data-table doc-table sr-close-table" aria-label={text.methodsLabel}>
    <thead>
      <tr>
        <th scope="col">{text.columns.method}</th>
        <th scope="col" className="doc-num">{text.columns.received}</th>
        <th scope="col" className="doc-num">{text.columns.refunded}</th>
        <th scope="col" className="doc-num">{text.columns.net}</th>
      </tr>
    </thead>
    <tbody>
      {day.methods.map((method) => (
        <tr key={method.method}>
          <th scope="row">{copy.showroomPayment.methods[method.method]}</th>
          <td className="doc-num">{rs(method.receivedPaisa)}</td>
          <td className="doc-num">{method.refundedPaisa > 0 ? `− ${rs(method.refundedPaisa)}` : "—"}</td>
          <td className="doc-num"><strong>{rs(method.netPaisa)}</strong></td>
        </tr>
      ))}
    </tbody>
  </table>
);

/** A closed day's figures as they were kept. */
const ClosedFigures: React.FC<{ closing: ShowroomDayClosing }> = ({ closing }) => (
  <>
    <dl className="sr-close-sums">
      <div><dt>{text.opening}</dt><dd>{rs(closing.openingCashPaisa)}</dd></div>
      <div><dt>{text.sales}</dt><dd>{rs(closing.salesCashPaisa)}</dd></div>
      <div><dt>{text.expected}</dt><dd>{rs(closing.expectedCashPaisa)}</dd></div>
      <div><dt>{text.counted}</dt><dd>{rs(closing.countedCashPaisa)}</dd></div>
      <div className={closing.differencePaisa === 0 ? "is-paid" : "is-due"}><dt>{text.difference}</dt><dd>{differenceText(closing.differencePaisa)}</dd></div>
    </dl>
    <p className="gp-alert" role="status">✓ {text.closedBy(closing.closedBy, formatDateTime(closing.closedAt))}{closing.note ? ` — ${closing.note}` : ""}</p>
  </>
);

/** The opening and counted cash typed, with the expected cash and the difference as they are typed. */
const CountForm: React.FC<{ day: ShowroomDay; opening: string; counted: string; note: string; onChange: (patch: Partial<{ opening: string; counted: string; note: string }>) => void }> = ({ day, opening, counted, note, onChange }) => {
  const openingPaisa = opening.trim() === "" ? 0 : typedRupeesToPaisa(opening);
  const countedPaisa = counted.trim() === "" ? null : typedRupeesToPaisa(counted);
  const drawer = showroomDrawer(openingPaisa ?? 0, day.salesCashPaisa, countedPaisa ?? 0);
  const bad = openingPaisa === null || (counted.trim() !== "" && countedPaisa === null);
  return (
    <>
      <dl className="sr-close-sums">
        <div><dt>{text.sales}</dt><dd>{rs(day.salesCashPaisa)}</dd></div>
        <div><dt>{text.expected}</dt><dd>{rs(drawer.expectedPaisa)}</dd></div>
        {countedPaisa !== null && !bad ? (
          <div className={drawer.differencePaisa === 0 ? "is-paid" : "is-due"}><dt>{text.difference}</dt><dd>{differenceText(drawer.differencePaisa)}</dd></div>
        ) : null}
      </dl>
      <div className="sr-close-form">
        <div className="gp-field">
          <label htmlFor="sr-close-opening">{text.opening}</label>
          <input id="sr-close-opening" className="form-input" inputMode="decimal" value={opening} placeholder="0" aria-describedby="sr-close-opening-hint"
            onChange={(event) => onChange({ opening: event.target.value })} />
          <small id="sr-close-opening-hint" className="bill-field-hint">{text.openingHint}</small>
        </div>
        <label className="gp-field">
          <span>{text.counted}</span>
          <input className="form-input" inputMode="decimal" value={counted} onChange={(event) => onChange({ counted: event.target.value })} autoFocus />
        </label>
        {bad ? <p className="gp-alert gp-alert--warn" role="alert">⚠ {text.countedInvalid}</p> : null}
        <label className="gp-field sr-close-note">
          <span>{text.note}</span>
          <input className="form-input" value={note} maxLength={300} placeholder={text.notePlaceholder} onChange={(event) => onChange({ note: event.target.value })} />
        </label>
        <p className="bill-field-hint">{text.cannotUndo}</p>
      </div>
    </>
  );
};

export const CloseDayDialog: React.FC<CloseDayDialogProps> = ({ readOnly, isAdmin, onClose }) => {
  const writes = useShowroomWrites();
  const { push } = useNotifications();
  const [date, setDate] = useState(toIsoDate());
  const [day, setDay] = useState<ShowroomDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ opening: "", counted: "", note: "" });
  const [saving, setSaving] = useState(false);
  const [reopening, setReopening] = useState(false);

  const load = () => {
    setDay(null);
    setError(null);
    void writes.getDay(date).then((read) => (read.ok ? setDay(read.value) : setError(read.reason)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when the day changes
  useEffect(load, [date]);

  const openingPaisa = form.opening.trim() === "" ? 0 : typedRupeesToPaisa(form.opening);
  const countedPaisa = form.counted.trim() === "" ? null : typedRupeesToPaisa(form.counted);
  const canClose = !readOnly && day !== null && day.closing === null && countedPaisa !== null && openingPaisa !== null && !saving;

  const close = async () => {
    if (!day || countedPaisa === null || openingPaisa === null) return;
    setSaving(true);
    try {
      const result = await writes.closeDay({ businessDate: day.date, openingCashPaisa: openingPaisa, countedCashPaisa: countedPaisa, note: form.note.trim() });
      if (!result.ok) { push("error", copy.toast.failed, result.reason); return; }
      push("success", copy.toast.updated, text.closedToast(formatDate(day.date, day.date)));
      setDay({ ...day, closing: result.value });
    } finally { setSaving(false); }
  };

  const reopen = async (reason: string): Promise<string | null> => {
    if (!day) return null;
    const result = await writes.reopenDay(day.date, reason);
    if (!result.ok) return result.reason;
    push("success", copy.toast.updated, text.reopenedToast(formatDate(day.date, day.date)));
    setDay(result.value);
    setForm({ opening: "", counted: "", note: "" });
    setReopening(false);
    return null;
  };

  const body = () => {
    if (error) return <StateView kind="error" compact title={text.failed} message={error} onRetry={load} />;
    if (!day) return <StateView kind="loading" compact message={text.loading} />;
    return (
      <>
        <MethodTable day={day} />
        {day.unconfirmedCount > 0 ? <p className="gp-alert gp-alert--warn" role="status">⚠ {text.unconfirmed(day.unconfirmedCount, formatMoney(fromPaisa(day.unconfirmedPaisa)))}</p> : null}
        {day.closing ? <ClosedFigures closing={day.closing} /> : readOnly ? null : (
          <CountForm day={day} opening={form.opening} counted={form.counted} note={form.note} onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))} />
        )}
        {day.reopened.map((closing) => (
          <p key={closing.id} className="bill-field-hint">↺ {text.reopenedNote(closing.reopenedBy ?? "", formatDateTime(closing.reopenedAt ?? ""), closing.reopenReason ?? "")}</p>
        ))}
      </>
    );
  };

  const canReopen = !readOnly && isAdmin && day?.closing != null;
  const footer = (
    <>
      {canReopen ? <button type="button" className="btn btn-secondary" onClick={() => setReopening(true)}>{text.reopen}</button> : null}
      {readOnly || day?.closing ? null : (
        <button type="button" className="btn btn-primary" disabled={!canClose} onClick={() => void close()}>{saving ? text.saving : text.save}</button>
      )}
    </>
  );

  return (
    <Modal title={text.title(formatDate(date, date))} subtitle={text.intro} onClose={onClose} footer={footer} wide themed>
      <label className="gp-field sr-close-day">
        <span>{text.dayLabel}</span>
        <input type="date" className="form-input" value={date} max={toIsoDate()} onChange={(event) => { if (event.target.value) setDate(event.target.value); }} />
      </label>
      {body()}
      {reopening && day ? (
        <CancelShowroomDialog code={day.date} explain={text.reopenExplain} facts={[]}
          words={{ title: text.reopenTitle(formatDate(day.date, day.date)), confirm: text.reopen, busy: text.reopening, reasonLabel: text.reopenReasonLabel, reasonPlaceholder: text.reopenReasonPlaceholder }}
          onCancel={reopen} onClose={() => setReopening(false)} />
      ) : null}
    </Modal>
  );
};
