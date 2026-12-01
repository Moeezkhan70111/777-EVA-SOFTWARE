import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PICTURE_KINDS } from "@erp/domain";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { usePanZoom } from "./usePanZoom";
import { ViewerPanel, type KindTab } from "./ViewerPanel";
import { ViewerStage } from "./ViewerStage";

// A PICTURE, OPENED (owner's design, 2 Dec 2026: "this is my design of pictures opening, after clicking the article"):
//
//   ┌──────────────────────────────────────┬───────────────────────┐
//   │                                 [⛶]  │ [EVR GENTS]       ⋯ × │
//   │  ‹        the picture, large       › │ HUGO                  │
//   │                                      │ All 12 · Posters 3    │
//   │                                      │ Available colours     │
//   │                                      │ Gallery (12)  ▦ ☰     │
//   │                                      │ [⛶ View full screen]  │
//   └──────────────────────────────────────┴───────────────────────┘
//
// The gallery is every picture of the open picture's article (or the page's list, for a picture of no article); the
// tabs narrow it by kind, and ‹ › and ← → step through what they show. Full screen hides the panel and shows the zoom
// pill. Esc leaves full screen first, then closes. The app's own palette (blue and navy), not the design's purple.

const words = copy.pictures;

interface PictureViewerProps {
  /** The pictures the open one is shown among. */
  gallery: readonly Picture[];
  currentId: string;
  canWrite: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onSetArticle: (picture: Picture, article: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
}

const tabsOf = (gallery: readonly Picture[]): Array<{ tab: KindTab; count: number }> => [
  { tab: "ALL", count: gallery.length },
  ...PICTURE_KINDS.map((kind) => ({ tab: kind as KindTab, count: gallery.filter((picture) => picture.kind === kind).length })).filter((entry) => entry.count > 0),
];

const useKeys = (handlers: { onEscape: () => void; onStep: (by: number) => void; zoom: ReturnType<typeof usePanZoom> }) => {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { onEscape, onStep, zoom } = latest.current;
      if (event.key === "Escape") { event.stopPropagation(); onEscape(); }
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
  const { gallery, currentId, onOpen, onClose } = props;
  const [tab, setTab] = useState<KindTab>("ALL");
  const [fullScreen, setFullScreen] = useState(false);
  const zoom = usePanZoom();
  const closeRef = useRef<HTMLButtonElement>(null);
  const tabs = useMemo(() => tabsOf(gallery), [gallery]);
  const shown = useMemo(() => (tab === "ALL" ? gallery : gallery.filter((picture) => picture.kind === tab)), [gallery, tab]);
  const index = shown.findIndex((picture) => picture.id === currentId);
  const picture = gallery.find((item) => item.id === currentId);
  const step = (by: number) => { const next = shown[index + by]; if (next) onOpen(next.id); };

  useKeys({ onEscape: () => (fullScreen ? setFullScreen(false) : onClose()), onStep: step, zoom });
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => { zoom.fit(); }, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tab that no longer holds the open picture opens its first.
  useEffect(() => { if (index < 0 && shown[0]) onOpen(shown[0].id); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!picture) return null;

  return createPortal(
    <div className={fullScreen ? "pv pv--full" : "pv"} role="dialog" aria-modal="true" aria-label={words.viewer(picture.name)}>
      <ViewerStage picture={picture} zoom={zoom} fullScreen={fullScreen} hasPrevious={index > 0} hasNext={index >= 0 && index < shown.length - 1}
        onPrevious={() => step(-1)} onNext={() => step(1)} onFullScreen={() => setFullScreen(!fullScreen)} />
      {fullScreen ? null : (
        <ViewerPanel picture={picture} gallery={shown} tab={tab} tabs={tabs} canWrite={props.canWrite} onTab={setTab} onOpen={onOpen}
          onFullScreen={() => setFullScreen(true)} onClose={onClose} onRename={props.onRename} onSetArticle={props.onSetArticle} onRemove={props.onRemove} closeRef={closeRef} />
      )}
    </div>,
    document.body
  );
};
