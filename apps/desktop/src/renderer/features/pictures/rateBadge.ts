import type { Corner } from "./emptySpace";

// THE RATE BADGE written on a Colors picture's priced copy, in the company's own poster style (owner's SK59 poster,
// 15 Dec 2026): a red box with a navy border and a thin white line inside it, SIZE and RATE at the top split by a white
// line, then one row a size with its rate. In a corner it sits flush with the picture's edges, its border only on the
// sides that face the picture, and its inner corner rounded; anywhere else it is a rounded box on its own.

export interface RateRow {
  size: string;
  rate: string;
}

export interface BadgeLayout {
  fontPx: number;
  headFont: number;
  rowFont: number;
  padY: number;
  headHeight: number;
  rowHeight: number;
  sizeColumn: number;
  rateColumn: number;
  /** The navy border and the white line inside it. */
  border: number;
  line: number;
  /** The whole badge, borders included. */
  width: number;
  height: number;
}

const token = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const family = (): string => token("--sp-font", "sans-serif");
const headFontOf = (px: number) => `800 ${px}px ${family()}`;
const rowFontOf = (px: number) => `italic 800 ${px}px ${family()}`;

const widest = (context: CanvasRenderingContext2D, font: string, texts: readonly string[]): number => {
  context.font = font;
  return Math.max(...texts.map((text) => context.measureText(text).width));
};

/** The badge's measures at a font size, in the picture's pixels. */
export const measureBadge = (context: CanvasRenderingContext2D, rows: readonly RateRow[], headings: { size: string; rate: string }, fontPx: number): BadgeLayout => {
  const headFont = Math.round(fontPx * 1.05);
  const rowFont = Math.round(fontPx * 0.9);
  const padX = Math.round(fontPx * 0.6);
  const padY = Math.round(fontPx * 0.35);
  const headHeight = Math.round(fontPx * 1.45);
  const rowHeight = Math.round(fontPx * 1.15);
  const border = Math.max(2, Math.round(fontPx * 0.2));
  const line = Math.max(1, Math.round(fontPx * 0.1));
  const column = (heading: string, values: string[]) =>
    Math.ceil(Math.max(widest(context, headFontOf(headFont), [heading]), widest(context, rowFontOf(rowFont), values)) + padX * 2);
  const sizeColumn = column(headings.size, rows.map((row) => row.size));
  const rateColumn = column(headings.rate, rows.map((row) => row.rate));
  const edge = border + line;
  return {
    fontPx, headFont, rowFont, padY, headHeight, rowHeight, sizeColumn, rateColumn, border, line,
    width: sizeColumn + rateColumn + edge * 2,
    height: headHeight + rowHeight * rows.length + padY * 2 + edge * 2,
  };
};

interface Rect { x: number; y: number; width: number; height: number }

const roundedRect = (context: CanvasRenderingContext2D, rect: Rect, radius: number): void => {
  const { x, y, width, height } = rect;
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
};

const inset = (rect: Rect, by: number): Rect => ({ x: rect.x + by, y: rect.y + by, width: rect.width - by * 2, height: rect.height - by * 2 });

/**
 * The shape drawn: the badge itself, or, in a corner, the badge stretched past the picture's two edges there, so only
 * the inner corner shows rounded and the border shows only on the sides facing the picture.
 */
const shapeOf = (box: Rect, corner: Corner | null, bleed: number): Rect => {
  if (!corner) return box;
  const left = corner.endsWith("left") ? bleed : 0;
  const top = corner.startsWith("top") ? bleed : 0;
  const right = corner.endsWith("right") ? bleed : 0;
  const bottom = corner.startsWith("bottom") ? bleed : 0;
  return { x: box.x - left, y: box.y - top, width: box.width + left + right, height: box.height + top + bottom };
};

/** Where the badge goes in a corner, flush with the picture's edges. */
export const cornerBox = (corner: Corner, picture: { width: number; height: number }, layout: BadgeLayout): Rect => ({
  x: corner.endsWith("left") ? 0 : picture.width - layout.width,
  y: corner.startsWith("top") ? 0 : picture.height - layout.height,
  width: layout.width,
  height: layout.height,
});

/** Paints the badge into `box` (its full size, from measureBadge), flush in `corner` when it has one. */
export const paintBadge = (
  context: CanvasRenderingContext2D, layout: BadgeLayout, rows: readonly RateRow[], headings: { size: string; rate: string },
  box: Rect, corner: Corner | null
): void => {
  const radius = Math.round(layout.fontPx * 0.9);
  const shape = shapeOf(box, corner, radius + layout.border + layout.line);
  const white = token("--white", "white");
  roundedRect(context, shape, radius);
  context.fillStyle = token("--sp-navy", "navy");
  context.fill();
  roundedRect(context, inset(shape, layout.border), radius - layout.border);
  context.fillStyle = white;
  context.fill();
  roundedRect(context, inset(shape, layout.border + layout.line), radius - layout.border - layout.line);
  context.fillStyle = token("--sp-red", "red");
  context.fill();

  const edge = layout.border + layout.line;
  const left = box.x + edge;
  const top = box.y + edge + layout.padY;
  const sizeMiddle = left + layout.sizeColumn / 2;
  const rateMiddle = left + layout.sizeColumn + layout.rateColumn / 2;
  context.fillStyle = white;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = headFontOf(layout.headFont);
  context.fillText(headings.size, sizeMiddle, top + layout.headHeight / 2);
  context.fillText(headings.rate, rateMiddle, top + layout.headHeight / 2);
  context.font = rowFontOf(layout.rowFont);
  rows.forEach((row, index) => {
    const middle = top + layout.headHeight + layout.rowHeight * index + layout.rowHeight / 2;
    context.fillText(row.size, sizeMiddle, middle);
    context.fillText(row.rate, rateMiddle, middle);
  });
  // The white line between SIZE and RATE, from the top of the badge's red to its foot.
  context.fillRect(left + layout.sizeColumn - layout.line / 2, box.y + edge + layout.padY * 0.5, layout.line * 1.5, box.height - edge * 2 - layout.padY);
};
