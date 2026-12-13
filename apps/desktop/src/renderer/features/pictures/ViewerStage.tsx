import React from "react";
import { PICTURE_KIND } from "@erp/domain";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import type { PanZoom } from "./usePanZoom";
import { usePictureImage } from "./usePictures";
import { useCutOut } from "./cutOutBackground";

// THE PICTURE, LARGE: the left of the viewer (owner's design, 2 Dec 2026): the picture on a soft stage, round ‹ › to the
// previous and next picture of the gallery, and full screen at the top right. Zoomed with the wheel (or, in full screen,
// the − / + pill along the foot) and dragged when zoomed.

const words = copy.pictures;

interface ViewerStageProps {
  picture: Picture;
  zoom: PanZoom;
  fullScreen: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onFullScreen: () => void;
}

const ExpandIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
  </svg>
);

export const ViewerStage: React.FC<ViewerStageProps> = ({ picture, zoom, fullScreen, hasPrevious, hasNext, onPrevious, onNext, onFullScreen }) => {
  const image = usePictureImage(picture.id, "full");
  const src = useCutOut(picture.id, image.src, "full", picture.kind !== PICTURE_KIND.POSTER);
  return (
    <div className="pv-stage" onWheel={zoom.onWheel} onPointerDown={zoom.onPointerDown} onPointerMove={zoom.onPointerMove} onPointerUp={zoom.onPointerUp}>
      {src ? (
        <img src={src} alt={picture.name} draggable={false} className={[zoom.zoom > 1 ? "is-zoomed" : "", picture.kind === PICTURE_KIND.POSTER ? "" : "is-cut"].join(" ").trim() || undefined}
          style={{ transform: `translate(${zoom.offset.x}px, ${zoom.offset.y}px) scale(${zoom.zoom})` }} />
      ) : (
        <p className="pv-wait">{image.loaded ? words.onItsWay : ""}</p>
      )}
      <button type="button" className="pv-round pv-expand" aria-label={fullScreen ? words.exitFullScreen : words.fullScreen} title={fullScreen ? words.exitFullScreen : words.fullScreen}
        aria-pressed={fullScreen} onClick={onFullScreen}><ExpandIcon /></button>
      {hasPrevious ? <button type="button" className="pv-round pv-prev" aria-label={words.previous} onClick={onPrevious}>‹</button> : null}
      {hasNext ? <button type="button" className="pv-round pv-next" aria-label={words.next} onClick={onNext}>›</button> : null}
      {fullScreen ? (
        <div className="pv-zoom" role="group" aria-label={words.zoomTools}>
          <button type="button" aria-label={words.zoomOut} title={words.zoomOut} disabled={zoom.zoom <= 1} onClick={zoom.zoomOut}>−</button>
          <span aria-live="polite">{Math.round(zoom.zoom * 100)}%</span>
          <button type="button" aria-label={words.zoomIn} title={words.zoomIn} onClick={zoom.zoomIn}>+</button>
          <button type="button" onClick={zoom.fit}>{words.fit}</button>
        </div>
      ) : null}
    </div>
  );
};
