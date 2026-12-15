// WHERE THE PRICE TAG GOES (owner, 14 Dec 2026: "the price thing is hiding the products. it should utilize the empty
// space on the picture"). The picture is looked at as a small grid. Each cell gets a DETAIL score: how sharply it changes
// from its neighbours (edges, text, a slipper's outline) plus how far its brightness is from the picture's background
// (read from the picture's border). A plain or softly patterned background scores low; products, logos and words score
// high. The tag is then tried at every position, and the one covering the least detail wins. Pure functions: no canvas.

/** How many cells the grid is across its longer side. Fine enough to find gaps between slippers, quick to search. */
export const GRID_SIDE = 160;

/** The background's brightness: the median of the picture's outermost cells. */
const backgroundLight = (light: Float32Array, width: number, height: number): number => {
  const edge: number[] = [];
  for (let x = 0; x < width; x++) edge.push(light[x], light[(height - 1) * width + x]);
  for (let y = 1; y < height - 1; y++) edge.push(light[y * width], light[y * width + width - 1]);
  edge.sort((a, b) => a - b);
  return edge[Math.floor(edge.length / 2)] ?? 255;
};

/** Each cell's brightness, from RGBA pixels (transparent counts as white). */
export const lightOf = (rgba: Uint8ClampedArray, width: number, height: number): Float32Array => {
  const light = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const alpha = rgba[i * 4 + 3] / 255;
    const value = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    light[i] = value * alpha + 255 * (1 - alpha);
  }
  return light;
};

/** Each cell's detail: its edge strength plus half its distance from the background's brightness. */
export const detailOf = (light: Float32Array, width: number, height: number): Float32Array => {
  const background = backgroundLight(light, width, height);
  const detail = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      const right = x + 1 < width ? light[at + 1] : light[at];
      const below = y + 1 < height ? light[at + width] : light[at];
      detail[at] = Math.abs(right - light[at]) + Math.abs(below - light[at]) + 0.5 * Math.abs(light[at] - background);
    }
  }
  return detail;
};

/** A summed-area table, one row and column larger, so any box's total is four lookups. */
const summedArea = (values: Float32Array, width: number, height: number): Float64Array => {
  const table = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += values[y * width + x];
      table[(y + 1) * (width + 1) + x + 1] = table[y * (width + 1) + x + 1] + row;
    }
  }
  return table;
};

/** A cell with more detail than this is part of something (a slipper, a label, a logo); a wave of the ground is less. */
export const OBJECT_DETAIL = 30;
/** Cells around everything found that the tag keeps clear of, so it never touches a slipper's edge or a word. */
export const CLEARANCE = 2;

/** 1 for every cell that is part of something or within CLEARANCE of it, 0 for open ground. */
export const objectMask = (detail: Float32Array, width: number, height: number): Float32Array => {
  const mask = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (detail[y * width + x] <= OBJECT_DETAIL) continue;
      for (let dy = -CLEARANCE; dy <= CLEARANCE; dy++) {
        for (let dx = -CLEARANCE; dx <= CLEARANCE; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height) mask[ny * width + nx] = 1;
        }
      }
    }
  }
  return mask;
};

export interface Spot {
  x: number;
  y: number;
  /** How many cells of something (objectMask) the box covers: 0 is open ground only. */
  covered: number;
  /** The average detail under the box: lower is emptier. */
  score: number;
}

const better = (a: Spot, b: Spot | null): boolean => !b || a.covered < b.covered || (a.covered === b.covered && a.score <= b.score);

const boxTotal = (table: Float64Array, row: number, x: number, y: number, boxWidth: number, boxHeight: number): number =>
  table[(y + boxHeight) * row + x + boxWidth] - table[y * row + x + boxWidth] - table[(y + boxHeight) * row + x] + table[y * row + x];

/**
 * The best place for a box of boxWidth × boxHeight cells, at least `margin` cells from every side: the one covering
 * fewest cells of something (objectMask), then the one with least detail. Of equal places the last one searched wins,
 * which leans the tag towards the bottom right, where a price is usually read. Null when the box does not fit.
 */
export const emptiestSpot = (detail: Float32Array, width: number, height: number, boxWidth: number, boxHeight: number, margin: number): Spot | null => {
  if (boxWidth + 2 * margin > width || boxHeight + 2 * margin > height || boxWidth < 1 || boxHeight < 1) return null;
  const details = summedArea(detail, width, height);
  const objects = summedArea(objectMask(detail, width, height), width, height);
  const row = width + 1;
  let best: Spot | null = null;
  for (let y = margin; y + boxHeight <= height - margin; y++) {
    for (let x = margin; x + boxWidth <= width - margin; x++) {
      const spot = { x, y, covered: Math.round(boxTotal(objects, row, x, y, boxWidth, boxHeight)), score: boxTotal(details, row, x, y, boxWidth, boxHeight) / (boxWidth * boxHeight) };
      if (better(spot, best)) best = spot;
    }
  }
  return best;
};

/** The tag's sizes, largest first: it shrinks only when no open ground is big enough for the larger one. */
export const TAG_SCALES: readonly number[] = [1, 0.9, 0.8, 0.72, 0.65, 0.58, 0.52, 0.46, 0.4];

/**
 * Where the tag goes and at what scale. `boxAt(scale)` gives the tag's size in cells at a scale. The largest scale that
 * fits on open ground (covering nothing) wins. When no size does, the place covering least of anything, at any size; of
 * those, the larger tag.
 */
export const placeTag = (
  detail: Float32Array, width: number, height: number, margin: number,
  boxAt: (scale: number) => { width: number; height: number }
): { spot: Spot; scale: number } | null => {
  let fallback: { spot: Spot; scale: number } | null = null;
  for (const scale of TAG_SCALES) {
    const box = boxAt(scale);
    const spot = emptiestSpot(detail, width, height, box.width, box.height, margin);
    if (!spot) continue;
    if (spot.covered === 0) return { spot, scale };
    if (!fallback || spot.covered < fallback.spot.covered) fallback = { spot, scale };
  }
  return fallback;
};

export type Corner = "bottom-right" | "bottom-left" | "top-right" | "top-left";
/** The corners in the order they are tried: bottom right first, where the company's posters put the rate. */
export const CORNERS: readonly Corner[] = ["bottom-right", "bottom-left", "top-right", "top-left"];
/** A badge in a corner is still preferred down to this size; smaller than that, any clear place at a larger size wins. */
export const MIN_CORNER_SCALE = 0.58;

/** The box flush in a corner: what it covers. Null when it does not fit. */
export const cornerSpot = (detail: Float32Array, width: number, height: number, boxWidth: number, boxHeight: number, corner: Corner): Spot | null => {
  if (boxWidth > width || boxHeight > height || boxWidth < 1 || boxHeight < 1) return null;
  const x = corner.endsWith("left") ? 0 : width - boxWidth;
  const y = corner.startsWith("top") ? 0 : height - boxHeight;
  const row = width + 1;
  const objects = summedArea(objectMask(detail, width, height), width, height);
  const details = summedArea(detail, width, height);
  return { x, y, covered: Math.round(boxTotal(objects, row, x, y, boxWidth, boxHeight)), score: boxTotal(details, row, x, y, boxWidth, boxHeight) / (boxWidth * boxHeight) };
};

/**
 * Where the rate badge goes (owner's SK59 poster, 15 Dec 2026): flush in a clear corner, bottom right first, at the
 * largest size down to MIN_CORNER_SCALE; otherwise anywhere clear (placeTag), as large as fits. A badge never covers a
 * slipper, a label or a logo when any size fits clear of them.
 */
export const placeBadge = (
  detail: Float32Array, width: number, height: number, margin: number,
  boxAt: (scale: number) => { width: number; height: number }
): { spot: Spot; scale: number; corner: Corner | null } | null => {
  for (const scale of TAG_SCALES.filter((value) => value >= MIN_CORNER_SCALE)) {
    const box = boxAt(scale);
    for (const corner of CORNERS) {
      const spot = cornerSpot(detail, width, height, box.width, box.height, corner);
      if (spot && spot.covered === 0) return { spot, scale, corner };
    }
  }
  const free = placeTag(detail, width, height, margin, boxAt);
  return free ? { ...free, corner: null } : null;
};
