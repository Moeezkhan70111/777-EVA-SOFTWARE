// THE PICTURES PAGE (owner, 29 Nov 2026: "make a card named pictures. inside that make a way to upload an image. set its
// name. add a search bar to search that image. make filters buttons for (With rate, without rate, Posters)"). One set of
// rules for the upload dialog and for the database, which checks again.

/** What a picture is: a rate list with rates, one without, or a poster. */
export const PICTURE_KIND = { WITH_RATE: "WITH_RATE", WITHOUT_RATE: "WITHOUT_RATE", POSTER: "POSTER" } as const;
export type PictureKind = (typeof PICTURE_KIND)[keyof typeof PICTURE_KIND];
/** In the order they are offered and shown: Colors (WITHOUT_RATE) first, then With rate, then Posters (owner, 14 Dec 2026). */
export const PICTURE_KINDS: readonly PictureKind[] = [PICTURE_KIND.WITHOUT_RATE, PICTURE_KIND.WITH_RATE, PICTURE_KIND.POSTER];

/** Pictures in kind order (PICTURE_KINDS), keeping their own order within a kind. */
export const byPictureKind = <T extends { kind: PictureKind }>(pictures: readonly T[]): T[] =>
  [...pictures].sort((a, b) => PICTURE_KINDS.indexOf(a.kind) - PICTURE_KINDS.indexOf(b.kind));

/** The files a picture may be, and the extension each is kept under. */
export const PICTURE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type PictureMimeType = keyof typeof PICTURE_TYPES;

export const PICTURE_NAME_MAX = 80;
/** 15 MB: a phone photo or a printed poster's file, never a video or a whole catalogue. */
export const PICTURE_MAX_BYTES = 15 * 1024 * 1024;
/** The thumbnail's longest side, in pixels: sharp in the grid, small to load. */
export const PICTURE_THUMB_SIDE = 480;

export const isPictureKind = (value: unknown): value is PictureKind => PICTURE_KINDS.includes(value as PictureKind);
export const isPictureType = (value: unknown): value is PictureMimeType => typeof value === "string" && value in PICTURE_TYPES;

/** A picture's name as kept: trimmed, single spaces. */
export const cleanPictureName = (raw: string): string => String(raw ?? "").trim().replace(/\s+/g, " ");

export const PICTURE_ARTICLE_MAX = 40;

/** The article a picture shows, as kept: trimmed, upper-case, single spaces, or null for none (owner, 29 Nov 2026). */
export const cleanPictureArticle = (raw: string | null | undefined): string | null => {
  const article = String(raw ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  return article === "" ? null : article;
};

/** Why an article cannot be kept on a picture, in words, or null. */
export const pictureArticleProblem = (raw: string | null | undefined): string | null => {
  const article = cleanPictureArticle(raw);
  return article !== null && article.length > PICTURE_ARTICLE_MAX ? `An article is at most ${PICTURE_ARTICLE_MAX} letters.` : null;
};

/** Why a picture cannot be added, in words, or null. */
export const pictureProblem = (input: { name: string; kind: unknown; mimeType: unknown; sizeBytes: number }): string | null => {
  const name = cleanPictureName(input.name);
  if (!name) return "Type the picture's name.";
  if (name.length > PICTURE_NAME_MAX) return `A name is at most ${PICTURE_NAME_MAX} letters.`;
  if (!isPictureKind(input.kind)) return "Choose what the picture is: Colors, With rate or Poster.";
  if (!isPictureType(input.mimeType)) return "Choose a JPG, PNG or WEBP picture.";
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) return "That file is empty.";
  if (input.sizeBytes > PICTURE_MAX_BYTES) return "That picture is larger than 15 MB. Choose a smaller one.";
  return null;
};

/** Where a picture's file and thumbnail are kept, in the cloud's store and in each computer's data folder. */
export const picturePaths = (id: string, mimeType: PictureMimeType): { file: string; thumb: string } => ({
  file: `${id}.${PICTURE_TYPES[mimeType]}`,
  thumb: `${id}.thumb.jpg`,
});

/**
 * Whether a picture shows a colour, by its name: pictures carry no colour of their own, so the viewer's colour filter
 * (owner's gallery brief, 2 Dec 2026) goes by the colour written in the name, e.g. "HUGO BLACK SIDE" shows BLACK. The
 * colour must stand as whole words ("BLUE" is not in "BLUEBELL"); case and extra spaces do not matter.
 */
export const pictureShowsColour = (name: string, colour: string): boolean => {
  const words = (text: string) => cleanPictureName(text).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const named = words(name);
  const wanted = words(colour);
  if (wanted.length === 0) return false;
  return named.some((_, start) => wanted.every((word, offset) => named[start + offset] === word));
};
