import { PICTURE_KIND, type PictureKind } from "@erp/domain";
import type { Picture } from "../../types/desktopApi";

// THE PICTURES PAGE'S CARDS (owner's square card brief, 2 Dec 2026): one card per article, opening the article's
// gallery; a picture of no article is a card of its own. The page's search and kind filter choose which cards show and
// which picture is the cover; the count is every picture of the article, since opening it shows them all.
//
// An article's THUMBNAIL is the card's cover. Since 13 Dec 2026 (owner: "if the image is thumbnail it should be shown after
// clicking the card of that article") it is also the first picture of the article's gallery: the card opens on it and
// counts it. It still stays out of the search and the kind filters, which choose cards, not covers.

export interface ArticleCard {
  key: string;
  /** The article, or the picture's name for a picture of no article. */
  title: string;
  article: string | null;
  /** The picture on the card: the article's thumbnail, or one of its pictures. */
  cover: Picture;
  /** The picture the viewer opens on: the article's thumbnail when it has one, otherwise one of its pictures. */
  opens: Picture;
  /** Every picture of the article, its thumbnail included (1 for a picture of no article). */
  count: number;
}

/** Splits a list into the pictures that show and each article's thumbnail (the newest, if an old one is still on its way). */
export const splitThumbnails = (rows: readonly Picture[]): { pictures: Picture[]; thumbnails: Map<string, Picture> } => {
  const pictures: Picture[] = [];
  const thumbnails = new Map<string, Picture>();
  for (const row of rows) {
    if (!row.isThumbnail || !row.article) pictures.push(row);
    else if (!thumbnails.has(row.article)) thumbnails.set(row.article, row);
  }
  return { pictures, thumbnails };
};

const pickPicture = (pictures: readonly Picture[], filter: PictureKind | "ALL"): Picture | undefined =>
  filter === "ALL" ? pictures.find((picture) => picture.kind !== PICTURE_KIND.POSTER) ?? pictures[0] : pictures[0];

/**
 * The cards for what the search and filter leave (`shown`, thumbnails never among them), in the order their first picture
 * appears; then, with All, articles that have only a thumbnail (`thumbnailOnly`). With All, a card without a thumbnail
 * shows the article's first picture that is not a poster (a product picture shows the article best), or its first.
 */
export const articleCards = (
  shown: readonly Picture[],
  all: readonly Picture[],
  thumbnails: ReadonlyMap<string, Picture>,
  thumbnailOnly: readonly Picture[],
  filter: PictureKind | "ALL"
): ArticleCard[] => {
  const totals = new Map<string, number>();
  for (const picture of all) if (picture.article) totals.set(picture.article, (totals.get(picture.article) ?? 0) + 1);
  const groups = new Map<string, Picture[]>();
  for (const picture of shown) {
    const key = picture.article ? `article:${picture.article}` : `picture:${picture.id}`;
    groups.set(key, [...(groups.get(key) ?? []), picture]);
  }
  const cards = [...groups].map(([key, pictures]): ArticleCard => {
    const first = pictures[0]!;
    const opens = pickPicture(pictures, filter) ?? first;
    const thumbnail = first.article ? thumbnails.get(first.article) : undefined;
    const count = first.article ? (totals.get(first.article) ?? 1) + (thumbnail ? 1 : 0) : 1;
    return { key, title: first.article ?? first.name, article: first.article, cover: thumbnail ?? opens, opens: thumbnail ?? opens, count };
  });
  const alone = thumbnailOnly.map((thumbnail): ArticleCard => ({
    key: `article:${thumbnail.article}`, title: thumbnail.article ?? thumbnail.name, article: thumbnail.article, cover: thumbnail, opens: thumbnail, count: 1,
  }));
  return [...cards, ...alone];
};
