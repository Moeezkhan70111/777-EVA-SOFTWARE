import React, { useEffect, useRef, useState } from "react";
import { PICTURE_KIND } from "@erp/domain";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { usePictureImage } from "./usePictures";
import { useCutOut } from "./cutOutBackground";

// THE GALLERY in the viewer's panel (owner's design and gallery brief, 2 Dec 2026): what the filters leave, as tiles in a
// grid or as named rows in a list, in a box that scrolls inside the panel however many pictures an article has. A
// thumbnail is read only once it scrolls near the box (IntersectionObserver), so an article of hundreds stays quick.
// The open one is ringed, the rest are quieter, and the open one is kept in view as ‹ › move through the list.

const words = copy.pictures;

export type GalleryLayout = "grid" | "list";

/** True once the element has come within 200px of the scroll box; always true where there is no IntersectionObserver. */
const useNearView = (ref: React.RefObject<HTMLElement | null>): boolean => {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const element = ref.current;
    if (near || !element) return undefined;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); },
      { root: element.closest(".pv-gallery-items"), rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, near]);
  return near;
};

const Item: React.FC<{ picture: Picture; current: boolean; layout: GalleryLayout; onOpen: () => void }> = ({ picture, current, layout, onOpen }) => {
  const ref = useRef<HTMLButtonElement>(null);
  const near = useNearView(ref);
  const image = usePictureImage(picture.id, "thumb", near);
  const src = useCutOut(picture.id, image.src, "thumb", picture.kind !== PICTURE_KIND.POSTER);
  useEffect(() => { if (current) ref.current?.scrollIntoView?.({ block: "nearest" }); }, [current]);
  return (
    <button ref={ref} type="button" className={`pv-item pv-item--${layout}${current ? " is-on" : ""}`} aria-current={current ? "true" : undefined}
      aria-label={words.open(picture.name)} title={picture.name} onClick={onOpen}>
      <span className={picture.kind === PICTURE_KIND.POSTER ? "pv-item-thumb" : "pv-item-thumb is-cut"}>{src ? <img src={src} alt="" draggable={false} /> : null}</span>
      {layout === "list" ? <span className="pv-item-name">{picture.name}</span> : null}
    </button>
  );
};

interface ViewerGalleryProps {
  pictures: readonly Picture[];
  currentId: string;
  layout: GalleryLayout;
  onLayout: (layout: GalleryLayout) => void;
  onOpen: (id: string) => void;
}

export const ViewerGallery: React.FC<ViewerGalleryProps> = ({ pictures, currentId, layout, onLayout, onOpen }) => (
  <section className="pv-gallery" aria-label={words.gallery(pictures.length)}>
    <div className="pv-gallery-head">
      <h3>{words.gallery(pictures.length)}</h3>
      <div className="pv-layout" role="radiogroup" aria-label={words.galleryLayout}>
        {(["grid", "list"] as const).map((option) => (
          <button key={option} type="button" role="radio" aria-checked={layout === option} className={layout === option ? "is-on" : undefined}
            aria-label={words.layouts[option]} title={words.layouts[option]} onClick={() => onLayout(option)}>
            <span className={option === "grid" ? "pv-icon-grid" : "pv-icon-list"} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
    <div className={`pv-gallery-items pv-gallery-items--${layout}`}>
      {pictures.map((picture) => <Item key={picture.id} picture={picture} current={picture.id === currentId} layout={layout} onOpen={() => onOpen(picture.id)} />)}
    </div>
  </section>
);
