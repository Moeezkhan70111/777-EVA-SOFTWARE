import { PICTURE_KIND, pictureShowsColour } from "@erp/domain";
import type { Picture } from "../../types/desktopApi";

// What the picture viewer shows (owner's gallery brief, 2 Dec 2026): an article's pictures narrowed by exactly two tabs,
// All and Posters, and by one colour (or All colours). A colour is matched by the picture's name (pictureShowsColour).
// ‹ › and the gallery go through the narrowed list only.

export type KindTab = "ALL" | typeof PICTURE_KIND.POSTER;
export const KIND_TABS: readonly KindTab[] = ["ALL", PICTURE_KIND.POSTER];

export interface ViewerFilter {
  tab: KindTab;
  /** null: All colours. */
  colour: string | null;
}

const inTab = (picture: Picture, tab: KindTab): boolean => tab === "ALL" || picture.kind === tab;
const inColour = (picture: Picture, colour: string | null): boolean => colour === null || pictureShowsColour(picture.name, colour);

export const shownPictures = (gallery: readonly Picture[], filter: ViewerFilter): Picture[] =>
  gallery.filter((picture) => inTab(picture, filter.tab) && inColour(picture, filter.colour));

/** Each tab's count under the chosen colour, so a tab never promises pictures it cannot show. */
export const tabCounts = (gallery: readonly Picture[], colour: string | null): Array<{ tab: KindTab; count: number }> =>
  KIND_TABS.map((tab) => ({ tab, count: shownPictures(gallery, { tab, colour }).length }));

/** Each colour's count under the chosen tab: 0 means no picture of the article is named with it. */
export const colourCounts = (gallery: readonly Picture[], tab: KindTab, colours: readonly string[]): Array<{ colour: string; count: number }> =>
  colours.map((colour) => ({ colour, count: shownPictures(gallery, { tab, colour }).length }));
