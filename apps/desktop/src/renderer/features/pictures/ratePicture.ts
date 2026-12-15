import { PICTURE_KIND, PICTURE_NAME_MAX, fromPaisa } from "@erp/domain";
import { formatMoney, formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { DesktopApi, Picture } from "../../types/desktopApi";
import { GRID_SIDE, detailOf, lightOf, placeBadge } from "./emptySpace";
import { loadImage, thumbnailOf } from "./imageFile";
import { cornerBox, measureBadge, paintBadge, type RateRow } from "./rateBadge";

// A COLORS PICTURE'S PRICED COPY (owner, 14 Dec 2026): when a picture of an article's colours is uploaded, the app makes
// a second picture with the article's price from the Product List written on it, and keeps it under With rate. The price
// is the company's SIZE | RATE badge (rateBadge.ts, owner's SK59 poster), flush in a clear corner or else in clear space
// (emptySpace.ts), so it covers none of the slippers if it can help it.
// Prices are integer paisa until they are written as words.

export interface SizePrice {
  size: string;
  sellingPricePaisa: number;
}

/** More sizes than this, at different prices, and the tag shows the range instead of one line a size. */
const MAX_SIZE_LINES = 5;

const rupees = (paisa: number): string => {
  const value = fromPaisa(paisa);
  return `Rs ${Number.isInteger(value) ? formatWholeMoney(value) : formatMoney(value)}`;
};

/** The number a size starts with ("7/10" → 7, "10/12 (XL)" → 10), for putting sizes in order; Infinity for none. */
const sizeStart = (size: string): number => {
  const match = /\d+/.exec(size);
  return match ? Number(match[0]) : Number.POSITIVE_INFINITY;
};

/** Sizes smallest first: 1/3, 4/6, 7/10, 10/12. */
export const bySize = <T extends { size: string }>(prices: readonly T[]): T[] =>
  [...prices].sort((a, b) => sizeStart(a.size) - sizeStart(b.size) || a.size.localeCompare(b.size));

/** The size prices in a reply, kept only when well formed (R25: the reply is checked, not trusted), smallest size first. */
export const pricesOf = (value: unknown): SizePrice[] => {
  const prices = typeof value === "object" && value !== null ? (value as { prices?: unknown }).prices : undefined;
  if (!Array.isArray(prices)) return [];
  const valid = prices.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { size, sellingPricePaisa } = entry as { size?: unknown; sellingPricePaisa?: unknown };
    if (typeof size !== "string" || typeof sellingPricePaisa !== "number" || !Number.isInteger(sellingPricePaisa) || sellingPricePaisa <= 0) return [];
    return [{ size, sellingPricePaisa }];
  });
  return bySize(valid);
};

/** The badge's rows: each size and its rate, in rupees without "Rs", as the company's posters write it (e.g. 630). */
export const rateRows = (prices: readonly SizePrice[]): RateRow[] =>
  bySize(prices).map((price) => {
    const value = fromPaisa(price.sellingPricePaisa);
    return { size: price.size, rate: Number.isInteger(value) ? formatWholeMoney(value) : formatMoney(value) };
  });

/**
 * What the price tag says: one price when every size costs the same, one line a size when a few sizes differ, and the
 * lowest to highest price when many do. Nothing when no size has a price.
 */
export const rateLines = (prices: readonly SizePrice[]): string[] => {
  if (prices.length === 0) return [];
  const distinct = [...new Set(prices.map((price) => price.sellingPricePaisa))].sort((a, b) => a - b);
  if (distinct.length === 1) return [rupees(distinct[0])];
  if (prices.length <= MAX_SIZE_LINES) return prices.map((price) => `${price.size}   ${rupees(price.sellingPricePaisa)}`);
  return [`${rupees(distinct[0])} – ${rupees(distinct[distinct.length - 1])}`];
};

/** The priced copy's name: the picture's own name and RATE, within the longest name a picture may have. */
export const rateCopyName = (name: string): string => `${name.trim().slice(0, PICTURE_NAME_MAX - 5)} RATE`;

const token = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** The picture's detail, cell by cell, on a small grid (emptySpace.ts), and how many cells one pixel is. */
const detailGrid = (canvas: HTMLCanvasElement) => {
  const cell = GRID_SIDE / Math.max(canvas.width, canvas.height);
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * cell));
  small.height = Math.max(1, Math.round(canvas.height * cell));
  const context = small.getContext("2d");
  if (!context) return null;
  context.drawImage(canvas, 0, 0, small.width, small.height);
  const pixels = context.getImageData(0, 0, small.width, small.height).data;
  return { cell, width: small.width, height: small.height, detail: detailOf(lightOf(pixels, small.width, small.height), small.width, small.height) };
};

/**
 * Draws the rate badge on the picture already on the canvas: flush in a clear corner, or in clear space, as large as
 * fits (emptySpace.ts). Without a grid it goes in the bottom right corner.
 */
const drawBadge = (context: CanvasRenderingContext2D, canvas: HTMLCanvasElement, rows: readonly RateRow[]): void => {
  const headings = { size: copy.pictures.badgeSize, rate: copy.pictures.badgeRate };
  const unit = Math.min(canvas.width, canvas.height);
  const baseFont = Math.max(16, Math.round(unit * 0.045));
  const margin = Math.round(unit * 0.02);
  const grid = detailGrid(canvas);
  const placed = grid
    ? placeBadge(grid.detail, grid.width, grid.height, Math.ceil(margin * grid.cell), (scale) => {
        const size = measureBadge(context, rows, headings, Math.round(baseFont * scale));
        return { width: Math.ceil(size.width * grid.cell) + 1, height: Math.ceil(size.height * grid.cell) + 1 };
      })
    : null;
  const layout = measureBadge(context, rows, headings, Math.round(baseFont * (placed?.scale ?? 1)));
  const corner = placed ? placed.corner : "bottom-right";
  const box = corner || !placed || !grid
    ? cornerBox(corner ?? "bottom-right", canvas, layout)
    : { x: Math.round(placed.spot.x / grid.cell), y: Math.round(placed.spot.y / grid.cell), width: layout.width, height: layout.height };
  paintBadge(context, layout, rows, headings, box, corner);
};

export interface MadePicture {
  dataUrl: string;
  thumbDataUrl: string;
  width: number;
  height: number;
}

/** The picture with its price tag, as a JPEG, and its thumbnail. Throws when the picture cannot be drawn. */
export const makeRatePicture = async (dataUrl: string, rows: readonly RateRow[]): Promise<MadePicture> => {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.fillStyle = token("--white", "white");
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  drawBadge(context, canvas, rows);
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.92), thumbDataUrl: thumbnailOf(canvas, canvas.width, canvas.height), width: canvas.width, height: canvas.height };
};

export type RateCopyOutcome = { made: true; picture: Picture } | { made: false; reason: string };

/**
 * Draws a Colors picture's priced copy again (owner, 15 Dec 2026: the copy kept the old tag after the badge changed).
 * The new copy is made first; only then are the old copies of this picture (same name + RATE, under With rate) removed,
 * so a failure leaves the old copy in place. Removing marks them removed, never deletes them.
 */
export const remakeRateCopy = async (api: DesktopApi, picture: Picture): Promise<RateCopyOutcome> => {
  const words = copy.pictures;
  if (!picture.article) return { made: false, reason: words.rateCopyNeedsArticle };
  const file = await api.getPictureImage(picture.id, "full").catch(() => null);
  if (!file || !file.accepted || !file.value) return { made: false, reason: words.rateCopyNoFile };
  const name = rateCopyName(picture.name);
  const listed = await api.listPictures({ search: name, kind: PICTURE_KIND.WITH_RATE }).catch(() => null);
  const old = listed && listed.accepted ? listed.value.filter((item) => item.name === name) : [];
  const made = await addRateCopy(api, { name: picture.name, article: picture.article, dataUrl: file.value });
  if (!made.made) return made;
  for (const item of old) await api.removePicture(item.id).catch(() => null);
  return made;
};

/**
 * A picture's article changed (owner, 15 Dec 2026: "if I change article, the price also changes"). The Colors picture
 * and its priced copy are one picture, so both move: the price is drawn again for the new article and the old copy goes.
 * From the priced copy, its Colors picture (the same name without RATE) is found and moved with it. Nothing happens for a
 * poster, a thumbnail, a cleared article, or a priced copy whose Colors picture is not there (null).
 */
export const followArticle = async (api: DesktopApi, picture: Picture, article: string, all: readonly Picture[]): Promise<RateCopyOutcome | null> => {
  if (!article.trim() || picture.isThumbnail) return null;
  if (picture.kind === PICTURE_KIND.WITHOUT_RATE) return remakeRateCopy(api, { ...picture, article });
  if (picture.kind !== PICTURE_KIND.WITH_RATE) return null;
  const source = all.find((item) => item.kind === PICTURE_KIND.WITHOUT_RATE && !item.isThumbnail && rateCopyName(item.name) === picture.name);
  if (!source) return null;
  const moved = await api.setPictureArticle(source.id, article).catch(() => null);
  if (!moved || !moved.accepted) return { made: false, reason: moved ? moved.reason : copy.pictures.actionFailed };
  return remakeRateCopy(api, moved.value);
};

/** Makes and keeps the priced copy of a Colors picture. Never throws: what went wrong comes back in words. */
export const addRateCopy = async (api: DesktopApi, source: { name: string; article: string; dataUrl: string }): Promise<RateCopyOutcome> => {
  const words = copy.pictures;
  const info = await api.getPictureArticleInfo(source.article).catch(() => null);
  if (!info || !info.accepted) return { made: false, reason: words.rateCopyNoInfo };
  const rows = rateRows(pricesOf(info.value));
  if (rows.length === 0) return { made: false, reason: words.rateCopyNoPrice(source.article.trim().toUpperCase()) };
  const made = await makeRatePicture(source.dataUrl, rows).catch(() => null);
  if (!made) return { made: false, reason: words.rateCopyFailed };
  const reply = await api
    .addPicture({ name: rateCopyName(source.name), kind: PICTURE_KIND.WITH_RATE, article: source.article, isThumbnail: false, mimeType: "image/jpeg", ...made })
    .catch(() => ({ accepted: false as const, reason: words.rateCopyFailed }));
  return reply.accepted ? { made: true, picture: reply.value } : { made: false, reason: reply.reason };
};
