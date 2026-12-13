import { useMemo } from "react";
import { cleanPictureName, PICTURE_KINDS, type PictureKind } from "@erp/domain";
import type { Picture } from "../../types/desktopApi";
import { articleCards, splitThumbnails, type ArticleCard } from "./articleCards";

// What the Pictures page shows from every picture: the cards for the search and the kind filter, each filter's count,
// and the gallery the viewer opens with. Thumbnails (local 130) are card covers, kept out of the search and the kind
// filters; in the viewer an article's thumbnail is the first picture of its gallery (owner, 13 Dec 2026).

export type PictureFilter = PictureKind | "ALL";

/** The pictures whose name or article has the searched text. */
const matching = (pictures: readonly Picture[], search: string): Picture[] => {
  const needle = cleanPictureName(search).toUpperCase();
  if (!needle) return [...pictures];
  return pictures.filter((picture) => picture.name.toUpperCase().includes(needle) || (picture.article ?? "").includes(needle));
};

const countKinds = (pictures: readonly Picture[]): Record<PictureFilter, number> => {
  const result = { ALL: pictures.length } as Record<PictureFilter, number>;
  for (const kind of PICTURE_KINDS) result[kind] = 0;
  for (const picture of pictures) result[picture.kind] += 1;
  return result;
};

export interface PictureCards {
  /** Every picture that shows (no thumbnails). */
  pictures: Picture[];
  thumbnails: Map<string, Picture>;
  cards: ArticleCard[];
  counts: Record<PictureFilter, number>;
}

export const usePictureCards = (rows: readonly Picture[], search: string, filter: PictureFilter): PictureCards =>
  useMemo(() => {
    const { pictures, thumbnails } = splitThumbnails(rows);
    const found = matching(pictures, search);
    const shown = filter === "ALL" ? found : found.filter((picture) => picture.kind === filter);
    const withPictures = new Set(pictures.map((picture) => picture.article));
    const thumbnailOnly = filter === "ALL" ? matching([...thumbnails.values()], search).filter((thumbnail) => !withPictures.has(thumbnail.article)) : [];
    return { pictures, thumbnails, cards: articleCards(shown, pictures, thumbnails, thumbnailOnly, filter), counts: countKinds(found) };
  }, [rows, search, filter]);

/** The pictures the viewer shows the open one among: its article's, its thumbnail first; or itself alone. */
export const galleryOf = (opened: Picture | null, pictures: readonly Picture[], thumbnails: ReadonlyMap<string, Picture>): Picture[] => {
  if (!opened) return [];
  if (!opened.article) return [opened];
  const thumbnail = thumbnails.get(opened.article);
  const rest = pictures.filter((picture) => picture.article === opened.article);
  return thumbnail ? [thumbnail, ...rest] : rest.length > 0 ? rest : [opened];
};
