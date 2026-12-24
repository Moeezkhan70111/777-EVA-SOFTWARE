import React, { useRef, useState } from "react";
import { ProgressButton, useProgress } from "../../components/shared/ProgressButton";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import { SALARIES_PASSWORD_MIN_LENGTH } from "../../../shared/salariesAccess";
import { salariesRefusalOf, salariesStatusOf, type SalariesStatus } from "./salariesAccess";
import { SalaryField } from "./SalaryField";
import { HangingKey } from "./SalaryIcons";

// THE SALARIES LOCK on PC1 (owner, 8 Dec 2026: "PC1 requires a password to open salaries card"):
//
//   🔒 Salaries are locked
//   SALARIES PASSWORD  [ •••••• ]                     [Open Salaries]
//                                                    Change password   (administrators)
//
// The first time, an administrator sets the password here (twice, so a typo does not lock everyone out); anyone else is
// told an administrator must. One field and one action (Hick); the password is checked by the main process, which also
// refuses every salary read until it is (main/salariesAccess.ts).
//
// THE LOOK (owner, 24 Dec 2026: "redesign the password page in the salary theme, centred, an appropriate size"): one
// card of the Salaries width-family, centred in the page under the Salaries title. Its head is the band of the Salaries
// summary's first card, a key hanging on its cord from the top right corner; under it the field, one full-width Open Salaries,
// and Change password as a quiet link beneath (administrators only). Green (owner, 24 Dec 2026: "make the theme of it
// green, increase the width"): the Dana page's green tone, and the showroom bill's boxes, the label sitting inside the box
// until it is typed in (placeholder " " is what lets the CSS tell an empty box). Open Salaries and Save password are the
// shared three-state button (pressed, working, done), and the page moves on only after the done state has shown.

const text = copy.salariesLock;

interface SalariesLockProps {
  status: SalariesStatus;
  isAdmin: boolean;
  onStatus: (status: SalariesStatus) => void;
}

export const SalariesLock: React.FC<SalariesLockProps> = ({ status, isAdmin, onStatus }) => {
  const [changing, setChanging] = useState(false);
  let body: React.ReactNode;
  if (!status.passwordSet && !isAdmin) body = <LockCard title={text.notSetTitle} hint={text.notSetHint} />;
  else if (!status.passwordSet) body = <PasswordForm title={text.firstTitle} askCurrent={false} onDone={onStatus} />;
  else if (changing) body = <PasswordForm title={text.changeLabel} askCurrent onDone={(next) => { setChanging(false); onStatus(next); }} onCancel={() => setChanging(false)} />;
  else body = <UnlockForm onUnlocked={onStatus} onChange={isAdmin ? () => setChanging(true) : undefined} />;

  return (
    <div className="page doc-themed cl-page sal-page">
      <header className="cl-head"><div className="cl-head-title"><h1>{copy.salaries.title}</h1></div></header>
      <div className="sal-lock-stage">
        <LockedPageGhost />
        <div className="sal-lock-front">{body}</div>
      </div>
    </div>
  );
};

const GHOST_ROWS = [0, 1, 2, 3, 4, 5, 6];

/**
 * Behind the card, the Salaries page's shape blurred and faded: the three figures and the employee rows, with nothing in
 * them (owner, 24 Dec 2026: "look how empty the background is"). Pictures only: hidden from a screen reader, no data.
 */
const LockedPageGhost: React.FC = () => (
  <div className="sal-lock-ghost" aria-hidden="true">
    <div className="sal-ghost-cards"><span className="sal-ghost-card sal-ghost-card--hero" /><span className="sal-ghost-card" /><span className="sal-ghost-card" /></div>
    <div className="sal-ghost-table">
      {GHOST_ROWS.map((row) => (
        <div key={row} className="sal-ghost-row"><span className="sal-ghost-face" /><span className="sal-ghost-bar sal-ghost-bar--name" /><span className="sal-ghost-bar" /><span className="sal-ghost-bar" /><span className="sal-ghost-bar sal-ghost-bar--pay" /></div>
      ))}
    </div>
  </div>
);

/** The Salaries lock's card: the blue head with its picture, title and one line, then whatever is asked. */
const LockCard: React.FC<{ title: string; hint?: string; children?: React.ReactNode }> = ({ title, hint, children }) => (
  <section className="sal-lock" aria-labelledby="sal-lock-title">
    <HangingKey />
    <div className="sal-lock-head">
      <h2 id="sal-lock-title" className="sal-lock-title">{title}</h2>
      {hint ? <p className="sal-lock-hint">{hint}</p> : null}
    </div>
    {children ? <div className="sal-lock-body">{children}</div> : null}
  </section>
);

const UnlockForm: React.FC<{ onUnlocked: (status: SalariesStatus) => void; onChange?: () => void }> = ({ onUnlocked, onChange }) => {
  const api = useDesktopApi();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const { state, run } = useProgress();
  const opened = useRef<SalariesStatus | null>(null);

  /** Resolves true only when the password opened Salaries; the page moves on after the done state. */
  const open = async (): Promise<boolean> => {
    try {
      const reply: unknown = await api.unlockSalaries(password);
      const next = salariesStatusOf(reply);
      if (next?.unlocked) { opened.current = next; return true; }
      setProblem(salariesRefusalOf(reply, text.failed));
      setPassword("");
    } catch {
      setProblem(text.failed);
    }
    return false;
  };
  const submit = () => {
    if (!password) { setProblem(text.required); return; }
    setProblem(undefined);
    void run(open, () => { if (opened.current) onUnlocked(opened.current); });
  };

  return (
    <LockCard title={text.lockedTitle} hint={text.lockedHint}>
    <form className="sal-form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <SalaryField id="sal-lock-password" label={text.passwordLabel} type="password" value={password} problem={problem} onChange={setPassword} required autoFocus maxLength={100} placeholder=" " />
      <div className="sal-lock-actions">
        <ProgressButton type="submit" className="btn btn-primary sal-lock-go" state={state} idleLabel={text.open} busyLabel={text.opening} doneLabel={text.opened} />
        {onChange ? <button type="button" className="sal-lock-link" onClick={onChange}>{text.change}</button> : null}
      </div>
    </form>
    </LockCard>
  );
};

interface PasswordFormProps {
  title: string;
  hint?: string;
  askCurrent: boolean;
  onDone: (status: SalariesStatus) => void;
  onCancel?: () => void;
}

type PasswordField = "current" | "next" | "again";

/** What is wrong with the passwords as typed, field by field. The main process checks again. */
function passwordProblems(values: Record<PasswordField, string>, askCurrent: boolean): Partial<Record<PasswordField, string>> {
  const problems: Partial<Record<PasswordField, string>> = {};
  if (askCurrent && !values.current) problems.current = text.required;
  if (values.next.length < SALARIES_PASSWORD_MIN_LENGTH) problems.next = text.tooShort(SALARIES_PASSWORD_MIN_LENGTH);
  else if (values.again !== values.next) problems.again = text.notSame;
  return problems;
}

const PasswordForm: React.FC<PasswordFormProps> = ({ title, hint, askCurrent, onDone, onCancel }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const [values, setValues] = useState<Record<PasswordField, string>>({ current: "", next: "", again: "" });
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { state, run } = useProgress();
  const saved = useRef<SalariesStatus | null>(null);
  const problems = tried ? passwordProblems(values, askCurrent) : {};
  const set = (field: PasswordField) => (value: string) => setValues((current) => ({ ...current, [field]: value }));

  /** Resolves true only when the password was saved; the card moves on after the done state. */
  const save = async (): Promise<boolean> => {
    try {
      const reply: unknown = await api.setSalariesPassword({ current: values.current, next: values.next });
      const next = salariesStatusOf(reply);
      if (next) { saved.current = next; push("success", text.savedTitle, text.savedBody); return true; }
      setRefusal(salariesRefusalOf(reply, text.failed));
    } catch {
      setRefusal(text.failed);
    }
    return false;
  };
  const submit = () => {
    setTried(true);
    setRefusal(null);
    if (Object.keys(passwordProblems(values, askCurrent)).length > 0) return;
    void run(save, () => { if (saved.current) onDone(saved.current); });
  };

  return (
    <LockCard title={title} hint={hint}>
    <form className="sal-form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {askCurrent ? <SalaryField id="sal-lock-current" label={text.currentLabel} type="password" value={values.current} problem={problems.current} onChange={set("current")} required autoFocus maxLength={100} placeholder=" " /> : null}
      <SalaryField id="sal-lock-next" label={text.newLabel} type="password" value={values.next} problem={problems.next} onChange={set("next")} required autoFocus={!askCurrent} maxLength={100} placeholder=" " />
      <SalaryField id="sal-lock-again" label={text.confirmLabel} type="password" value={values.again} problem={problems.again} onChange={set("again")} required maxLength={100} placeholder=" " />
      {refusal ? <p className="sal-problem sal-refusal" role="alert">⚠ {refusal}</p> : null}
      <div className="sal-lock-actions">
        <ProgressButton type="submit" className="btn btn-primary sal-lock-go" state={state} idleLabel={text.save} busyLabel={text.saving} doneLabel={text.saved} />
        {onCancel ? <button type="button" className="sal-lock-link" onClick={onCancel}>{text.cancel}</button> : null}
      </div>
    </form>
    </LockCard>
  );
};
