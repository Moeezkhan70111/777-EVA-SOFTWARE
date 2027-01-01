import React from "react";
import { copy } from "../../../config/copy";
import { MoveInIcon, MoveOutIcon, ReturnIcon, ReturnOutIcon } from "../StoreIcons";
import type { StoreMode } from "./storeTabs";

// MOVE IN | MOVE OUT (0.4.2, the owner's design) — one pill under STORE, a blue thumb behind the active half that slides
// across when the side changes (data-side tells the CSS where).
//
// TWO HALVES, EACH WITH ITS RETURN INSIDE (owner, 24 Dec 2026: "keep just two buttons, move in and move out; inside
// them, on the right side, put the Return Move In icon and the Return Move Out icon respectively"):
//
//   (  ⤓ Move in              [↩]  )(  ⤒ Move out             [↪]  )
//
// The half is Move in or Move out; its round icon on the right is that side's return. Both are buttons beside each other
// inside the half (a button never holds another). The return's icon turns white-on-blue while its mode is on. A
// session open anywhere still shows: as the "Open · packets/quantity" chip on a half, as a dot on a return icon, and in
// words for a screen reader. Which one is on is said by aria-pressed, never by colour alone. Keys 1 to 4 still pick.
//
// WHICH OF THE FOUR IS OPEN (owner, 24 Dec 2026: "difficult to distinguish which tab is open"): when a return is on, its
// icon opens into a white pill that names it ("↩ Return Move In") and the Move in / Move out beside it fades back, so
// the open one is the only one that reads as on.

/** One mode's session, as the switch shows it. */
export interface ModeSession {
  open: boolean;
  packets: number;
  quantity?: string;
}

const stateLine = (session: ModeSession): string =>
  session.open ? copy.storeStation.sessionOpen(session.packets) : copy.storeStation.nothingStarted;

interface HalfProps {
  side: "in" | "out";
  mode: StoreMode;
  main: { mode: StoreMode; label: string; icon: React.FC; session: ModeSession };
  back: { mode: StoreMode; label: string; icon: React.FC; session: ModeSession };
  onSelect: (mode: StoreMode) => void;
}

const Half: React.FC<HalfProps> = ({ side, mode, main, back, onSelect }) => {
  const MainIcon = main.icon;
  const BackIcon = back.icon;
  const onSide = mode === main.mode || mode === back.mode;
  const backOn = mode === back.mode;
  return (
    <div className={`sp-mode-half sp-mode-half--${side}`} data-on={onSide || undefined}>
      <button type="button" className={`sp-mode sp-mode--${main.mode}`} aria-pressed={mode === main.mode} onClick={() => onSelect(main.mode)}>
        <span className="sp-mode-icon"><MainIcon /></span>
        <span className="sp-mode-name">{main.label}</span>
        {main.session.open ? <span className="sp-mode-chip" aria-hidden="true">{copy.storePage.modeOpen(main.session.packets, main.session.quantity)}</span> : null}
        <span className="sr-only">{stateLine(main.session)}</span>
      </button>
      <button type="button" className={`sp-mode-return sp-mode--${back.mode}`} aria-pressed={backOn} title={back.label} onClick={() => onSelect(back.mode)}>
        <BackIcon />
        {backOn ? <span className="sp-mode-return-name" aria-hidden="true">{back.label}</span> : null}
        {back.session.open ? <span className="sp-mode-return-dot" aria-hidden="true" /> : null}
        <span className="sr-only">{back.label}. {stateLine(back.session)}</span>
      </button>
    </div>
  );
};

interface ModeSwitchProps {
  mode: StoreMode;
  receiving: ModeSession;
  issuing: ModeSession;
  returning: ModeSession;
  returningOut: ModeSession;
  onSelect: (mode: StoreMode) => void;
}

export const ModeSwitch: React.FC<ModeSwitchProps> = ({ mode, receiving, issuing, returning, returningOut, onSelect }) => {
  const words = copy.storePage;
  const side = mode === "issuing" || mode === "returningOut" ? "out" : "in";
  return (
    <div className="sp-modes" data-side={side} role="group" aria-label={words.modesLabel} title={words.keyHint}>
      <Half side="in" mode={mode} onSelect={onSelect}
        main={{ mode: "receiving", label: words.receiving, icon: MoveInIcon, session: receiving }}
        back={{ mode: "returning", label: words.returning, icon: ReturnIcon, session: returning }} />
      <Half side="out" mode={mode} onSelect={onSelect}
        main={{ mode: "issuing", label: words.issuing, icon: MoveOutIcon, session: issuing }}
        back={{ mode: "returningOut", label: words.returningOut, icon: ReturnOutIcon, session: returningOut }} />
    </div>
  );
};
