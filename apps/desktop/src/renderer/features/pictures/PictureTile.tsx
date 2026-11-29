import React from "react";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { usePictureImage } from "./usePictures";

// One picture in the grid: its thumbnail, its name and its kind. The whole tile is the button that opens it large
// (Fitts: the biggest target there is). A picture whose file has not reached this computer yet says so.

const words = copy.pictures;

export const PictureTile: React.FC<{ picture: Picture; onOpen: () => void }> = ({ picture, onOpen }) => {
  const image = usePictureImage(picture.id, "thumb");
  return (
    <button type="button" className="pic-tile" onClick={onOpen} aria-label={words.open(picture.name)} data-testid={`picture-${picture.id}`}>
      <span className="pic-tile-frame">
        {image.src ? <img src={image.src} alt="" loading="lazy" draggable={false} /> : null}
        {!image.src && image.loaded ? <span className="pic-tile-wait">{words.onItsWay}</span> : null}
        {!image.loaded ? <span className="pic-tile-skeleton" aria-hidden="true" /> : null}
        <span className={`pic-kind pic-kind--${picture.kind.toLowerCase()}`}>{words.kind1[picture.kind]}</span>
      </span>
      <span className="pic-tile-name">{picture.name}</span>
      {picture.article ? <span className="pic-tile-article">{words.articleButton(picture.article)}</span> : null}
    </button>
  );
};
