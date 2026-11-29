import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { PICTURE_ARTICLE_MAX, PICTURE_NAME_MAX } from "@erp/domain";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { sizeText } from "./imageFile";
import { InlineEdit } from "./InlineEdit";
import { PictureStrip } from "./PictureStrip";
import { usePanZoom } from "./usePanZoom";
import { PICTURE_ARTICLES_LIST_ID } from "./usePictureArticles";
import { usePictureImage } from "./usePictures";

// A PICTURE, LARGE (owner, 29 Nov 2026: "user can click on image to magnify it"), in the app's own look (owner: "the
// opening of image does not goes according to theme"): the page's ground, a white bar with the name and the app's
// buttons, the picture on a white card, and along the foot every other picture of the same article (owner: "one article
// has multiple pictures ... see the other images of same article", PictureStrip). Zoomed with the buttons, the wheel or
// + / −, dragged when zoomed, the previous and next with the arrows or ← →, closed with ×, Esc or a click outside.
// Where pictures are written (MASTER_DATA) it can be renamed, given its article, or removed from here.

const words = copy.pictures;

interface PictureViewerProps {
  /** What ‹ › step through: the page's list, or the article's pictures when one was opened from the strip. */
  pictures: readonly Picture[];
  index: number;
  /** Every picture of the open picture's article. */
  sameArticle: readonly Picture[];
  canWrite: boolean;
  onIndex: (index: number) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onSetArticle: (picture: Picture, article: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
}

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

const Tools: React.FC<{ picture: Picture; zoom: ReturnType<typeof usePanZoom>; props: PictureViewerProps; closeRef: React.RefObject<HTMLButtonElement | null> }> = ({ picture, zoom, props, closeRef }) => (
  <div className="pic-view-tools">
    <button type="button" className="btn btn-secondary pic-view-btn" aria-label={words.zoomOut} title={words.zoomOut} disabled={zoom.zoom <= 1} onClick={zoom.zoomOut}>−</button>
    <span className="pic-view-zoom" aria-live="polite">{Math.round(zoom.zoom * 100)}%</span>
    <button type="button" className="btn btn-secondary pic-view-btn" aria-label={words.zoomIn} title={words.zoomIn} onClick={zoom.zoomIn}>+</button>
    <button type="button" className="btn btn-secondary pic-view-btn" onClick={zoom.fit}>{words.fit}</button>
    {props.canWrite ? (
      <>
        <InlineEdit key={`name-${picture.id}`} buttonText={words.rename} label={words.name} saveText={words.renameSave} value={picture.name} maxLength={PICTURE_NAME_MAX}
          inputId="picture-rename" onSave={(name) => props.onRename(picture, name)} />
        <InlineEdit key={`article-${picture.id}`} buttonText={picture.article ? words.articleButton(picture.article) : words.setArticle} label={words.article}
          saveText={words.renameSave} value={picture.article ?? ""} maxLength={PICTURE_ARTICLE_MAX} list={PICTURE_ARTICLES_LIST_ID}
          inputId="picture-article" onSave={(article) => props.onSetArticle(picture, article)} />
        <button type="button" className="btn btn-danger pic-view-btn" onClick={() => props.onRemove(picture)}>{words.remove}</button>
      </>
    ) : null}
    <button ref={closeRef} type="button" className="btn btn-secondary pic-view-btn pic-view-close" aria-label={words.close} title={words.close} onClick={props.onClose}>×</button>
  </div>
);

export const PictureViewer: React.FC<PictureViewerProps> = (props) => {
  const { pictures, index, sameArticle, onIndex, onOpen, onClose } = props;
  const picture = pictures[index];
  const image = usePictureImage(picture?.id ?? "", "full");
  const zoom = usePanZoom();
  const closeRef = useRef<HTMLButtonElement>(null);
  useKeys(props, zoom);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => { zoom.fit(); }, [picture?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!picture) return null;
  /** The floating cards of the article: the stage leaves them room (theme.css, .has-strip). */
  const hasStrip = Boolean(picture.article) && sameArticle.length > 1;

  return createPortal(
    <div className={hasStrip ? "pic-view doc-themed has-strip" : "pic-view doc-themed"} role="dialog" aria-modal="true" aria-label={words.viewer(picture.name)}>
      <header className="pic-view-bar">
        <div className="pic-view-title">
          <strong>{picture.name}</strong>
          <span>
            {words.position(index + 1, pictures.length)} · {picture.article ? `${words.articleButton(picture.article)} · ` : ""}
            {words.details(words.kind1[picture.kind], sizeText(picture.sizeBytes), picture.createdBy ?? "")}
          </span>
        </div>
        <Tools picture={picture} zoom={zoom} props={props} closeRef={closeRef} />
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
      <PictureStrip article={picture.article} pictures={sameArticle} currentId={picture.id} onOpen={onOpen} />
    </div>,
    document.body
  );
};
