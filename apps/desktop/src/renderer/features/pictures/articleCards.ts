import { PICTURE_KIND, type PictureKind } from "@erp/domain";
import type { Picture } from "../../types/desktopApi";

// THE PICTURES PAGE'S CARDS (owner's square card brief, 2 Dec 2026): one card per article, opening the article's
// gallery; a picture of no article is a card of its own. The page's search and kind filter choose which cards show and
// which picture is the cover; the count is always every picture of the article, since opening it shows them all.

export interface ArticleCard {
  key: string;
  /** The article, or the picture's name for a picture of no article. */
  title: string;
  article: string | null;
  /** The picture on the card, and the one the viewer opens on. */
  cover: Picture;
  /** Every picture of the article (1 for a picture of no article). */
  count: number;
}

/**
 * The cards for what the search and filter leave, in the order their first picture appears. With All, the cover is the
 * article's first picture that is not a poster (a product picture shows the article best), or its first one.
 */
export const articleCards = (shown: readonly Picture[], all: readonly Picture[], filter: PictureKind | "ALL"): ArticleCard[] => {
  const totals = new Map<string, number>();
  for (const picture of all) if (picture.article) totals.set(picture.article, (totals.get(picture.article) ?? 0) + 1);
  const groups = new Map<string, Picture[]>();
  for (const picture of shown) {
    const key = picture.article ? `article:${picture.article}` : `picture:${picture.id}`;
    groups.set(key, [...(groups.get(key) ?? []), picture]);
  }
  return [...groups].map(([key, pictures]) => {
    const first = pictures[0]!;
    const cover = filter === "ALL" ? pictures.find((picture) => picture.kind !== PICTURE_KIND.POSTER) ?? first : first;
    return { key, title: first.article ?? first.name, article: first.article, cover, count: first.article ? totals.get(first.article) ?? 1 : 1 };
  });
};
