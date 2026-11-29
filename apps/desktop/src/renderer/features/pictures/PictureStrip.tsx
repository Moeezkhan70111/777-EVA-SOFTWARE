import React from "react";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { usePictureImage } from "./usePictures";

// MORE OF THIS ARTICLE (owner, 29 Nov 2026: "one article has multiple pictures. make so that when opened, user can also
// select and see the other images of same article"). Along the foot of the viewer: every picture of the open picture's
// article, the open one marked; a click shows that one. Not shown for a picture of no article, or the only one of it.

const words = copy.pictures;

const Thumb: React.FC<{ picture: Picture; current: boolean; onOpen: () => void }> = ({ picture, current, onOpen }) => {
  const image = usePictureImage(picture.id, "thumb");
  return (
    <button type="button" className={current ? "pic-strip-thumb is-on" : "pic-strip-thumb"} aria-current={current ? "true" : undefined}
      aria-label={words.open(picture.name)} title={picture.name} onClick={onOpen}>
      {image.src ? <img src={image.src} alt="" draggable={false} /> : <span className="pic-strip-wait" aria-hidden="true" />}
    </button>
  );
};

interface PictureStripProps {
  article: string | null;
  /** Every picture of that article, the open one among them. */
  pictures: readonly Picture[];
  currentId: string;
  onOpen: (id: string) => void;
}

export const PictureStrip: React.FC<PictureStripProps> = ({ article, pictures, currentId, onOpen }) => {
  if (!article || pictures.length < 2) return null;
  return (
    <nav className="pic-strip" aria-label={words.moreOf(article)}>
      <span className="pic-strip-title">{words.moreOf(article)} <span className="pic-strip-count">{pictures.length}</span></span>
      <div className="pic-strip-row">
        {pictures.map((picture) => <Thumb key={picture.id} picture={picture} current={picture.id === currentId} onOpen={() => onOpen(picture.id)} />)}
      </div>
    </nav>
  );
};
