import React, { useRef, useState } from "react";
import { copy } from "../../config/copy";
import { sizeText, type ChosenPicture } from "./imageFile";

// WHERE THE PICTURE GOES IN THE UPLOAD DIALOG (owner, 13 Dec 2026: "make the UI/UX good and according to theme").
// Empty: one big target (Fitts) to choose a file, which also takes a file dropped on it. Chosen: the picture on the
// cards' pale stage, its size under it, and a way to choose another.

const words = copy.pictures;
const ACCEPTED = "image/jpeg,image/png,image/webp";

const PictureIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" />
  </svg>
);

export const PictureDropZone: React.FC<{ chosen: ChosenPicture | null; onChoose: (file: File | undefined) => void }> = ({ chosen, onChoose }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = () => input.current?.click();

  const dropProps = {
    onDragOver: (event: React.DragEvent) => { event.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (event: React.DragEvent) => { event.preventDefault(); setOver(false); onChoose(event.dataTransfer.files[0]); },
  };

  return (
    <div className={over ? "pic-drop is-over" : "pic-drop"} {...dropProps}>
      <input ref={input} id="picture-file" className="sr-only" type="file" accept={ACCEPTED} onChange={(event) => onChoose(event.target.files?.[0])} />
      {chosen ? (
        <>
          <div className="pic-drop-stage"><img src={chosen.thumbDataUrl} alt={words.previewAlt} /></div>
          <div className="pic-drop-meta">
            <span className="pic-drop-size">{`${chosen.width} × ${chosen.height} · ${sizeText(chosen.sizeBytes)}`}</span>
            <button type="button" className="btn btn-secondary" onClick={pick}>{words.changeFile}</button>
          </div>
        </>
      ) : (
        <button type="button" className="pic-drop-empty" onClick={pick}>
          <span className="pic-drop-icon"><PictureIcon /></span>
          <span className="pic-drop-title">{words.chooseFile}</span>
          <span className="pic-drop-or">{words.orDropHere}</span>
          <span className="pic-drop-hint">{words.fileHint}</span>
        </button>
      )}
    </div>
  );
};
