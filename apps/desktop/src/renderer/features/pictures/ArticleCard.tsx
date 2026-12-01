import React from "react";
import { copy } from "../../config/copy";
import type { ArticleCard as Card } from "./articleCards";
import { useArticleInfo } from "./useArticleInfo";
import { usePictureImage } from "./usePictures";

// ONE ARTICLE ON THE PICTURES PAGE (owner's square card reference, 2 Dec 2026):
//
//   ┌──────────────────────────┐
//   │ (▣ 12 pictures)      (›) │   the count of the article's pictures; the round arrow says it opens
//   │      the cover, large     │   on a lavender ground; white backgrounds melt into it (multiply)
//   │ EVA SLIPPERS              │   Product Master's group of the article
//   │ HUGO               ▣▣     │   the article, an accent line under it; the stack when it has more
//   └──────────────────────────┘
//
// Always square. The whole card is one button that opens the article's gallery on its cover. Hover lifts the card,
// eases the cover in and fills the arrow; nothing glows.

const words = copy.pictures;

const PictureIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" />
  </svg>
);

const Chevron = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 6 6 6-6 6" />
  </svg>
);

export const ArticleCard: React.FC<{ card: Card; onOpen: () => void }> = ({ card, onOpen }) => {
  const image = usePictureImage(card.cover.id, "thumb");
  const info = useArticleInfo(card.article);
  const group = card.article ? info.groupName : words.kind1[card.cover.kind];
  return (
    <button type="button" className="pic-card" onClick={onOpen} aria-label={words.openArticle(card.title, card.count)} data-testid={`picture-card-${card.key}`}>
      <span className="pic-card-inner">
      <span className="pic-card-top">
        <span className="pic-card-count"><PictureIcon />{words.count(card.count)}</span>
        <span className="pic-card-go"><Chevron /></span>
      </span>
      <span className="pic-card-media">
        {image.src ? <img src={image.src} alt="" loading="lazy" draggable={false} /> : null}
        {!image.src && image.loaded ? <span className="pic-card-wait">{words.onItsWay}</span> : null}
      </span>
      <span className="pic-card-foot">
        <span className="pic-card-text">
          {group ? <span className="pic-card-group">{group}</span> : null}
          <span className="pic-card-title">{card.title}</span>
        </span>
        {card.count > 1 ? <span className="pic-card-stack" aria-hidden="true"><span /><span /><span><PictureIcon /></span></span> : null}
      </span>
      </span>
    </button>
  );
};
