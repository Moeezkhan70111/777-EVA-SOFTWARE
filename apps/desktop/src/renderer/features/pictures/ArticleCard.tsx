import React from "react";
import { copy } from "../../config/copy";
import type { ArticleCard as Card } from "./articleCards";
import { useArticleInfo } from "./useArticleInfo";
import { usePictureImage } from "./usePictures";

// ONE ARTICLE ON THE PICTURES PAGE (owner's card reference, 7 Dec 2026: "this is my preferred card design to click on it
// to see all the pictures of that article"):
//
//          ┌──────┐
//          │cover │              the cover rises out of the panel; white grounds melt into it (multiply)
//   ┌──────┤      ├──────┐
//   │      └──────┘      │
//   │        HUGO        │       the article, large and centred
//   │    EVA SLIPPERS    │       Product Master's group of the article (or the picture's kind)
//   │ ▣ 12   (See pictures)│     the count of its pictures, and the yellow pill that says what a click does
//   └────────────────────┘
//
// The whole card is one button (Fitts) that opens the article's gallery on its cover. The pill is its label made
// visible, not a second button. Hover lifts the card and raises the cover a little.

const words = copy.pictures;

const PictureIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" />
  </svg>
);

export const ArticleCard: React.FC<{ card: Card; onOpen: () => void }> = ({ card, onOpen }) => {
  const image = usePictureImage(card.cover.id, "thumb");
  const info = useArticleInfo(card.article);
  const group = card.article ? info.groupName : words.kind1[card.cover.kind];
  return (
    <button type="button" className="pic-card" onClick={onOpen} aria-label={words.openArticle(card.title, card.count)} data-testid={`picture-card-${card.key}`}>
      <span className="pic-card-panel" aria-hidden="true" />
      <span className="pic-card-media">
        {image.src ? <img src={image.src} alt="" loading="lazy" draggable={false} /> : null}
        {!image.src && image.loaded ? <span className="pic-card-wait">{words.onItsWay}</span> : null}
      </span>
      <span className="pic-card-body">
        <span className="pic-card-title">{card.title}</span>
        <span className="pic-card-group">{group ?? " "}</span>
        <span className="pic-card-foot">
          <span className="pic-card-count"><PictureIcon />{words.count(card.count)}</span>
          <span className="pic-card-pill">{words.seePictures}</span>
        </span>
      </span>
    </button>
  );
};
