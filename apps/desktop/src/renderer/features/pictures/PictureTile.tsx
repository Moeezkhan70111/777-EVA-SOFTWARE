import React from "react";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { usePictureImage } from "./usePictures";

// One picture on the Pictures page (owner, 2 Dec 2026: "make them more modern and good looking"): the picture large on
// the viewer's lavender ground with its kind as a frosted badge, then its name and its article. An article with more
// pictures shows as a small stack with their count, since opening it shows them all. The whole card is the button
// (Fitts). Hover lifts the card, eases the picture in and shows "View". A picture whose file has not reached this
// computer yet says so.

const words = copy.pictures;

const ExpandIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
  </svg>
);

interface PictureTileProps {
  picture: Picture;
  /** How many pictures its article has, this one included (1 for a picture of no article). */
  articleCount: number;
  onOpen: () => void;
}

export const PictureTile: React.FC<PictureTileProps> = ({ picture, articleCount, onOpen }) => {
  const image = usePictureImage(picture.id, "thumb");
  const stacked = articleCount > 1;
  return (
    <button type="button" className={stacked ? "pic-tile is-stacked" : "pic-tile"} onClick={onOpen} aria-label={words.open(picture.name)}
      data-testid={`picture-${picture.id}`}>
      <span className="pic-tile-frame">
        {image.src ? <img src={image.src} alt="" loading="lazy" draggable={false} /> : null}
        {!image.src && image.loaded ? <span className="pic-tile-wait">{words.onItsWay}</span> : null}
        {!image.loaded ? <span className="pic-tile-skeleton" aria-hidden="true" /> : null}
        <span className={`pic-kind pic-kind--${picture.kind.toLowerCase()}`}><span className="pic-kind-dot" aria-hidden="true" />{words.kind1[picture.kind]}</span>
        {stacked ? <span className="pic-tile-count">{words.count(articleCount)}</span> : null}
        <span className="pic-tile-view" aria-hidden="true"><ExpandIcon />{words.view}</span>
      </span>
      <span className="pic-tile-body">
        <span className="pic-tile-name">{picture.name}</span>
        {picture.article ? <span className="pic-tile-article">{picture.article}</span> : null}
      </span>
    </button>
  );
};
