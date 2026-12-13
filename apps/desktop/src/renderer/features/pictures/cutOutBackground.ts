import { useEffect, useState } from "react";

// PICTURES STAND WITH NO BACKGROUND (owner, 13 Dec 2026): on the card and in the viewer. The pictures are photos on
// white, kept as JPEGs (no transparency), so the white is cut out here, when a picture is shown: every picture already
// uploaded gets the same treatment. Posters are left as they were made. Only the white that touches the picture's edge goes (a flood from the border), so white
// inside the slipper stays. Where canvas is missing (tests) or anything fails, the picture shows as it is.

/** A pixel at least this light on every channel, and nearly grey, counts as the white ground. */
const GROUND_MIN = 228;
/** Below the ground but this light: the soft edge between ground and slipper, made partly see-through. */
const EDGE_MIN = 200;
const GREY_SPREAD = 24;

const lightness = (data: Uint8ClampedArray, at: number): number => {
  const r = data[at], g = data[at + 1], b = data[at + 2];
  if (Math.max(r, g, b) - Math.min(r, g, b) > GREY_SPREAD) return 0;
  return Math.min(r, g, b);
};

/** Marks the ground: every near-white pixel reachable from the border. */
const floodGround = (data: Uint8ClampedArray, width: number, height: number): Uint8Array => {
  const ground = new Uint8Array(width * height);
  // Each pixel is pushed at most once (it is marked as it is pushed), so one typed array of the picture's size is enough.
  const stack = new Int32Array(width * height);
  let top = 0;
  const push = (x: number, y: number) => {
    const i = y * width + x;
    if (ground[i] || lightness(data, i * 4) < GROUND_MIN) return;
    ground[i] = 1;
    stack[top++] = i;
  };
  for (let x = 0; x < width; x++) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y++) { push(0, y); push(width - 1, y); }
  while (top > 0) {
    const i = stack[--top];
    const x = i % width, y = (i - x) / width;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }
  return ground;
};

const touchesGround = (ground: Uint8Array, i: number, width: number): boolean =>
  ground[i - 1] === 1 || ground[i + 1] === 1 || ground[i - width] === 1 || ground[i + width] === 1;

/** Ground goes clear; light pixels beside it fade, so the edge stays smooth. */
const clearGround = (data: Uint8ClampedArray, ground: Uint8Array, width: number): void => {
  for (let i = 0; i < ground.length; i++) {
    if (ground[i]) { data[i * 4 + 3] = 0; continue; }
    const light = lightness(data, i * 4);
    if (light >= EDGE_MIN && touchesGround(ground, i, width)) {
      data[i * 4 + 3] = Math.round(255 * (GROUND_MIN - light) / (GROUND_MIN - EDGE_MIN));
    }
  }
};

const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("picture did not load"));
  image.src = src;
});

/** A pixel at least this opaque counts as the slipper when finding its edges. */
const SOLID_ALPHA = 24;

type Box = { left: number; top: number; width: number; height: number };

/** The smallest box around everything left after the ground is cut out; null when nothing is left. */
const solidBox = (data: Uint8ClampedArray, width: number, height: number): Box | null => {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < SOLID_ALPHA) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
};

/** The picture as a PNG with its white ground cut out and trimmed to the slipper's own edges, so the card can stand
 *  the slipper's lowest point on the podium. Null when that cannot be done here. */
export const cutOutWhiteBackground = async (src: string, maxSide = Infinity): Promise<string | null> => {
  const image = await loadImage(src);
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context || canvas.width === 0 || canvas.height === 0) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  clearGround(pixels.data, floodGround(pixels.data, canvas.width, canvas.height), canvas.width);
  const box = solidBox(pixels.data, canvas.width, canvas.height);
  if (!box) return null;
  const trimmed = document.createElement("canvas");
  trimmed.width = box.width;
  trimmed.height = box.height;
  const trimmedContext = trimmed.getContext("2d");
  if (!trimmedContext) return null;
  trimmedContext.putImageData(pixels, -box.left, -box.top, box.left, box.top, box.width, box.height);
  return trimmed.toDataURL("image/png");
};

type CutSize = "thumb" | "full";

/** Cut-outs already made this session, by picture id, one store per size. Full pictures are heavy, so few are kept. */
const KEEP: Record<CutSize, number> = { thumb: 400, full: 6 };
const cutOuts: Record<CutSize, Map<string, string>> = { thumb: new Map(), full: new Map() };
/** A full picture is cut out at most this big on its long side: sharp enough to zoom, quick enough to open. */
const FULL_MAX_SIDE = 2400;

const remember = (size: CutSize, pictureId: string, made: string): void => {
  const store = cutOuts[size];
  store.set(pictureId, made);
  const oldest = store.keys().next();
  if (store.size > KEEP[size] && !oldest.done) store.delete(oldest.value);
};

/**
 * The picture to show: its cut-out once it is ready; the picture as it is until then, if it cannot be cut, or when
 * `enabled` is false (a poster, often designed on white, is shown as it was made).
 */
export const useCutOut = (pictureId: string, src: string | null, size: CutSize, enabled = true): string | null => {
  const [cutOut, setCutOut] = useState<{ id: string; src: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const known = cutOuts[size].get(pictureId);
    if (known) { setCutOut({ id: pictureId, src: known }); return; }
    if (!src) return;
    let live = true;
    cutOutWhiteBackground(src, size === "full" ? FULL_MAX_SIDE : Infinity)
      .then((made) => {
        if (!made) return;
        remember(size, pictureId, made);
        if (live) setCutOut({ id: pictureId, src: made });
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [pictureId, src, size, enabled]);
  if (!enabled) return src;
  return cutOut?.id === pictureId ? cutOut.src : cutOuts[size].get(pictureId) ?? src;
};

/** The card's cover, cut out. */
export const useCutOutCover = (pictureId: string, src: string | null): string | null => useCutOut(pictureId, src, "thumb");
