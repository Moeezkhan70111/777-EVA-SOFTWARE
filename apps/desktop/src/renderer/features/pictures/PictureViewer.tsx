import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { useArticleInfo } from "./useArticleInfo";
import { usePanZoom } from "./usePanZoom";
import { ViewerPanel } from "./ViewerPanel";
import { ViewerStage } from "./ViewerStage";
import { shownPictures, type KindTab, type ViewerFilter } from "./viewerFilters";

// A PICTURE, OPENED (owner's design and gallery brief, 2 Dec 2026):
//
//   ┌─────────────────────────────────────────┬──────────────────────┐
//   │                                    [⛶]  │ [EVA SLIPPERS]   ⋯ × │
//   │  ‹         the picture, large         › │ HUGO                 │
//   │                                         │ ( All 12 | Posters 3)│
//   │                                         │ Available colours ●●●│
//   │                                         │ Gallery (12)   ▦ ☰   │
//   │                                         │ ▢▢▢▢  (scrolls)      │
//   └─────────────────────────────────────────┴──────────────────────┘
//
// The gallery is every picture of the open picture's article (or the page's list, for a picture of no article), narrowed
// by All / Posters and by a colour (viewerFilters). ‹ ›, ← → and the gallery go through what is shown; when a filter
// leaves the open picture out, the first shown one opens. Full screen hides the panel. Esc leaves full screen first,
// then closes; with the ⋯ menu open, Esc closes only the menu.

const words = copy.pictures;

interface PictureViewerProps {
  /** The pictures the open one is shown among. */
  gallery: readonly Picture[];
  currentId: string;
  /** The tab it opens on: the kind the page was filtered to, or All. */
  initialTab: KindTab;
  canWrite: boolean;
  /** The article's thumbnail, the first picture of its gallery: its menu can stop using it (local 130). */
  thumbnail: Picture | null;
  onSetThumbnail: (picture: Picture, isThumbnail: boolean) => void;
  /** Draws a Colors picture's priced copy again. */
  onRemakeRate: (picture: Picture) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onSetArticle: (picture: Picture, article: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
  onDeleteArticle: (article: string) => void;
}

const menuIsOpen = () => document.querySelector('.pv [aria-haspopup="menu"][aria-expanded="true"]') !== null;

const useKeys = (handlers: { onEscape: () => void; onStep: (by: number) => void; zoom: ReturnType<typeof usePanZoom> }) => {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { onEscape, onStep, zoom } = latest.current;
      if (event.key === "Escape") { event.stopPropagation(); if (!menuIsOpen()) onEscape(); }
      else if (event.key === "ArrowLeft") onStep(-1);
      else if (event.key === "ArrowRight") onStep(1);
      else if (event.key === "+" || event.key === "=") zoom.zoomIn();
      else if (event.key === "-") zoom.zoomOut();
      else if (event.key === "0") zoom.fit();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
};

export const PictureViewer: React.FC<PictureViewerProps> = (props) => {
  const { gallery, currentId, onOpen, onClose, initialTab } = props;
  const [filter, setFilter] = useState<ViewerFilter>({ tab: initialTab, colour: null });
  const [fullScreen, setFullScreen] = useState(false);
  const zoom = usePanZoom();
  const closeRef = useRef<HTMLButtonElement>(null);
  const picture = gallery.find((item) => item.id === currentId);
  const article = picture?.article ?? null;
  const info = useArticleInfo(article);
  const shown = useMemo(() => shownPictures(gallery, filter), [gallery, filter]);
  const index = shown.findIndex((item) => item.id === currentId);
  const step = (by: number) => { const next = shown[index + by]; if (next) onOpen(next.id); };

  useKeys({ onEscape: () => (fullScreen ? setFullScreen(false) : onClose()), onStep: step, zoom });
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => { zoom.fit(); }, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setFilter({ tab: initialTab, colour: null }), [article]); // eslint-disable-line react-hooks/exhaustive-deps
  // A filter that leaves the open picture out opens its first.
  useEffect(() => { if (index < 0 && shown[0]) onOpen(shown[0].id); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!picture) return null;

  return createPortal(
    <div className={fullScreen ? "pv-backdrop pv-backdrop--full" : "pv-backdrop"}>
      <div className={fullScreen ? "pv pv--full" : "pv"} role="dialog" aria-modal="true" aria-label={words.viewer(picture.name)}>
        <ViewerStage picture={picture} zoom={zoom} fullScreen={fullScreen} hasPrevious={index > 0} hasNext={index >= 0 && index < shown.length - 1}
          onPrevious={() => step(-1)} onNext={() => step(1)} onFullScreen={() => setFullScreen(!fullScreen)} />
        {fullScreen ? null : (
          <ViewerPanel picture={picture} gallery={gallery} shown={shown} filter={filter} info={info} canWrite={props.canWrite} thumbnail={props.thumbnail} onSetThumbnail={props.onSetThumbnail} onRemakeRate={props.onRemakeRate} onFilter={setFilter}
            onOpen={onOpen} onClose={onClose} onRename={props.onRename} onSetArticle={props.onSetArticle}
            onRemove={props.onRemove} onDeleteArticle={props.onDeleteArticle} closeRef={closeRef} />
        )}
      </div>
    </div>,
    document.body
  );
};
