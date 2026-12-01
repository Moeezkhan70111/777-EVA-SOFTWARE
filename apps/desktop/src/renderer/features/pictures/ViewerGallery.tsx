import React from "react";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { usePictureImage } from "./usePictures";

// THE GALLERY in the viewer's panel (owner's design, 2 Dec 2026): every picture of the article (or of the page's list,
// for a picture of no article), as tiles in a grid or as named rows in a list; the open one ringed. A click shows it.

const words = copy.pictures;

export type GalleryLayout = "grid" | "list";

const Item: React.FC<{ picture: Picture; current: boolean; layout: GalleryLayout; onOpen: () => void }> = ({ picture, current, layout, onOpen }) => {
  const image = usePictureImage(picture.id, "thumb");
  return (
    <button type="button" className={`pv-item pv-item--${layout}${current ? " is-on" : ""}`} aria-current={current ? "true" : undefined}
      aria-label={words.open(picture.name)} title={picture.name} onClick={onOpen}>
      <span className="pv-item-thumb">{image.src ? <img src={image.src} alt="" draggable={false} /> : null}</span>
      {layout === "list" ? (
        <span className="pv-item-text"><span className="pv-item-name">{picture.name}</span><span className="pv-item-kind">{words.kind1[picture.kind]}</span></span>
      ) : null}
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
            {option === "grid" ? <span className="pv-icon-grid" aria-hidden="true" /> : <span className="pv-icon-list" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
    <div className={`pv-gallery-items pv-gallery-items--${layout}`}>
      {pictures.map((picture) => <Item key={picture.id} picture={picture} current={picture.id === currentId} layout={layout} onOpen={() => onOpen(picture.id)} />)}
    </div>
  </section>
);
