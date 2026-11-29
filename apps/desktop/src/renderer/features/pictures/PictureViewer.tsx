import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { sizeText } from "./imageFile";
import { usePanZoom } from "./usePanZoom";
import { usePictureImage } from "./usePictures";

// A PICTURE, LARGE (owner, 29 Nov 2026: "user can click on image to magnify it"), in the app's own look (owner: "the
// opening of image does not goes according to theme"): the page's ground, a white bar with the name and the app's
// buttons, the picture on a white card. Over the whole window: the picture
// fitted to the screen, zoomed with the buttons, the wheel or + / −, dragged when zoomed, the previous and next with
// the arrows or ← →, closed with ×, Esc or a click outside. Where pictures are written (MASTER_DATA) it can be renamed
// or removed from here.

const words = copy.pictures;

interface PictureViewerProps {
  pictures: readonly Picture[];
  index: number;
  canWrite: boolean;
  onIndex: (index: number) => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
}

const RenameBar: React.FC<{ picture: Picture; onSave: (name: string) => Promise<boolean> }> = ({ picture, onSave }) => {
  const [name, setName] = useState<string | null>(null);
  if (name === null) return <button type="button" className="btn btn-secondary pic-view-btn" onClick={() => setName(picture.name)}>{words.rename}</button>;
  const save = async () => { if (await onSave(name)) setName(null); };
  return (
    <form className="pic-view-rename" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="sr-only" htmlFor="picture-rename">{words.name}</label>
      <input id="picture-rename" value={name} maxLength={80} autoFocus onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.stopPropagation()} />
      <button type="submit" className="btn btn-secondary pic-view-btn">{words.renameSave}</button>
    </form>
  );
};

const useKeys = (props: PictureViewerProps, zoom: ReturnType<typeof usePanZoom>) => {
  const latest = useRef({ props, zoom });
  latest.current = { props, zoom };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { props: p, zoom: z } = latest.current;
      if (event.key === "Escape") { event.stopPropagation(); p.onClose(); }
      else if (event.key === "ArrowLeft" && p.index > 0) p.onIndex(p.index - 1);
      else if (event.key === "ArrowRight" && p.index < p.pictures.length - 1) p.onIndex(p.index + 1);
      else if (event.key === "+" || event.key === "=") z.zoomIn();
      else if (event.key === "-") z.zoomOut();
      else if (event.key === "0") z.fit();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
};

export const PictureViewer: React.FC<PictureViewerProps> = (props) => {
  const { pictures, index, canWrite, onIndex, onClose, onRename, onRemove } = props;
  const picture = pictures[index];
  const image = usePictureImage(picture?.id ?? "", "full");
  const zoom = usePanZoom();
  const closeRef = useRef<HTMLButtonElement>(null);
  useKeys(props, zoom);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => { zoom.fit(); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!picture) return null;

  return createPortal(
    <div className="pic-view doc-themed" role="dialog" aria-modal="true" aria-label={words.viewer(picture.name)}>
      <header className="pic-view-bar">
        <div className="pic-view-title">
          <strong>{picture.name}</strong>
          <span>{words.position(index + 1, pictures.length)} · {words.details(words.kind1[picture.kind], sizeText(picture.sizeBytes), picture.createdBy ?? "")}</span>
        </div>
        <div className="pic-view-tools">
          <button type="button" className="btn btn-secondary pic-view-btn" aria-label={words.zoomOut} title={words.zoomOut} disabled={zoom.zoom <= 1} onClick={zoom.zoomOut}>−</button>
          <span className="pic-view-zoom" aria-live="polite">{Math.round(zoom.zoom * 100)}%</span>
          <button type="button" className="btn btn-secondary pic-view-btn" aria-label={words.zoomIn} title={words.zoomIn} onClick={zoom.zoomIn}>+</button>
          <button type="button" className="btn btn-secondary pic-view-btn" onClick={zoom.fit}>{words.fit}</button>
          {canWrite ? <RenameBar key={picture.id} picture={picture} onSave={(name) => onRename(picture, name)} /> : null}
          {canWrite ? <button type="button" className="btn btn-danger pic-view-btn" onClick={() => onRemove(picture)}>{words.remove}</button> : null}
          <button ref={closeRef} type="button" className="btn btn-secondary pic-view-btn pic-view-close" aria-label={words.close} title={words.close} onClick={onClose}>×</button>
        </div>
      </header>
      <div className="pic-view-stage" onMouseDown={(event) => { if (event.target === event.currentTarget && zoom.zoom === 1) onClose(); }}
        onWheel={zoom.onWheel} onPointerDown={zoom.onPointerDown} onPointerMove={zoom.onPointerMove} onPointerUp={zoom.onPointerUp}>
        {image.src ? (
          <img src={image.src} alt={picture.name} draggable={false} className={zoom.zoom > 1 ? "is-zoomed" : undefined}
            style={{ transform: `translate(${zoom.offset.x}px, ${zoom.offset.y}px) scale(${zoom.zoom})` }} />
        ) : (
          <p className="pic-view-wait">{image.loaded ? words.onItsWay : ""}</p>
        )}
        {index > 0 ? <button type="button" className="pic-view-nav pic-view-prev" aria-label={words.previous} onClick={() => onIndex(index - 1)}>‹</button> : null}
        {index < pictures.length - 1 ? <button type="button" className="pic-view-nav pic-view-next" aria-label={words.next} onClick={() => onIndex(index + 1)}>›</button> : null}
      </div>
    </div>,
    document.body
  );
};
