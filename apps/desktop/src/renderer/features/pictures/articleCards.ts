import { PICTURE_KIND, type PictureKind } from "@erp/domain";
import type { Picture } from "../../types/desktopApi";

// THE PICTURES PAGE'S CARDS (owner's square card brief, 2 Dec 2026): one card per article, opening the article's
// gallery; a picture of no article is a card of its own. The page's search and kind filter choose which cards show and
// which picture is the cover; the count is every picture of the article, since opening it shows them all.
//
// An article's THUMBNAIL (owner, 2 Dec 2026: "set an image as a thumbnail and it does not show in image sliders or
// anywhere else") is the card's cover and nothing more: it is never counted, filtered or shown in the viewer. An article
// with only a thumbnail still gets a card (count 0), so its thumbnail can be reached and changed.

export interface ArticleCard {
  key: string;
  /** The article, or the picture's name for a picture of no article. */
  title: string;
  article: string | null;
  /** The picture on the card: the article's thumbnail, or one of its pictures. */
  cover: Picture;
  /** The picture the viewer opens on: one of the article's pictures, or the thumbnail when there is nothing else. */
  opens: Picture;
  /** Every picture of the article, thumbnail not counted (1 for a picture of no article). */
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
    return { key, title: first.article ?? first.name, article: first.article, cover: thumbnail ?? opens, opens, count: first.article ? totals.get(first.article) ?? 1 : 1 };
  });
  const alone = thumbnailOnly.map((thumbnail): ArticleCard => ({
    key: `article:${thumbnail.article}`, title: thumbnail.article ?? thumbnail.name, article: thumbnail.article, cover: thumbnail, opens: thumbnail, count: 0,
  }));
  return [...cards, ...alone];
};
