import React from "react";
import { copy } from "../../config/copy";
import type { ArticleCard as Card } from "./articleCards";
import { useArticleInfo } from "./useArticleInfo";
import { usePictureImage } from "./usePictures";
import { useCutOutCover } from "./cutOutBackground";

// ONE ARTICLE ON THE PICTURES PAGE (owner's card reference, 13 Dec 2026):
//
//   ╭──────────────────────╮
//   │         [▣ 3 Pictures] │   the count, top right
//   │      the slipper       │   its cover, white ground cut out, rising out past the top edge,
//   │     ( podium  )        │   standing on a white podium
//   │~~~~~~~~~~~~~~~~~~~~~~~~│   a wave, lit cyan along its edge
//   │ ▌ HUGO                 │   the article, large, white
//   │ ▌ EVA SLIPPERS         │   Product Master's group (or the picture's kind), cyan
//   ╰──────────────────────╯
//
// The whole card is one button (Fitts) that opens the article's gallery on its cover; its name says so for screen
// readers. Hover lifts the card and raises the slipper a little.

const words = copy.pictures;

const PictureIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" />
  </svg>
);

/** The panel's top edge: high on the left, dipping past the middle, rising again at the right. */
const WAVE_EDGE = "M0,4 C22,-1 45,6 66,9 C82,11 93,7 100,1";

const Wave = () => (
  <svg className="pic-card-wave" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
    <path className="pic-card-wave-fill" d={`${WAVE_EDGE} L100,12 L0,12 Z`} />
    <path className="pic-card-wave-line" d={WAVE_EDGE} />
  </svg>
);

export const ArticleCard: React.FC<{ card: Card; onOpen: () => void }> = ({ card, onOpen }) => {
  const image = usePictureImage(card.cover.id, "thumb");
  const cover = useCutOutCover(card.cover.id, image.src);
  const info = useArticleInfo(card.article);
  const group = card.article ? info.groupName : words.kind1[card.cover.kind];
  return (
    <button type="button" className="pic-card" onClick={onOpen} aria-label={words.openArticle(card.title, card.count)} data-testid={`picture-card-${card.key}`}>
      <span className="pic-card-frame">
        <span className="pic-card-podium" aria-hidden="true" />
        <span className="pic-card-body">
          <Wave />
          <span className="pic-card-names">
            <span className="pic-card-title">{card.title}</span>
            {group ? <span className="pic-card-group">{group}</span> : null}
          </span>
        </span>
      </span>
      <span className="pic-card-media">
        {cover ? <img src={cover} alt="" loading="lazy" draggable={false} /> : null}
        {!cover && image.loaded ? <span className="pic-card-wait">{words.onItsWay}</span> : null}
      </span>
      <span className="pic-card-count"><PictureIcon />{words.count(card.count)}</span>
    </button>
  );
};
