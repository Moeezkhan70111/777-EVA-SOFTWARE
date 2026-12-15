import { describe, expect, it } from "vitest";
import { detailOf, emptiestSpot, lightOf, placeBadge, placeTag } from "./emptySpace";

// Owner, 14 Dec 2026: "the price thing is hiding the products. it should utilize the empty space on the picture".

/** A picture of width × height cells on a light ground, with dark "slippers" drawn where `dark` says. */
const picture = (width: number, height: number, dark: (x: number, y: number) => boolean): Uint8ClampedArray => {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = dark(x, y) ? 40 : 235;
      rgba.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return rgba;
};

const detailFor = (width: number, height: number, dark: (x: number, y: number) => boolean) =>
  detailOf(lightOf(picture(width, height, dark), width, height), width, height);

const overlaps = (spot: { x: number; y: number }, box: { width: number; height: number }, dark: (x: number, y: number) => boolean) => {
  for (let y = spot.y; y < spot.y + box.height; y++) for (let x = spot.x; x < spot.x + box.width; x++) if (dark(x, y)) return true;
  return false;
};

describe("finding the empty space for the price tag", () => {
  it("puts the tag in the gap between products, never on one", () => {
    // Two rows of slippers with an empty band between them, and an empty bottom-left patch.
    const dark = (x: number, y: number) => (y >= 5 && y < 30) || (y >= 45 && y < 70 && x >= 40);
    const detail = detailFor(100, 80, dark);
    const spot = emptiestSpot(detail, 100, 80, 20, 10, 2);
    expect(spot).not.toBeNull();
    expect(overlaps(spot!, { width: 20, height: 10 }, dark)).toBe(false);
    expect(spot!.covered).toBe(0);
  });

  it("shrinks the tag only when the full size has no empty place", () => {
    // Slippers fill the picture inside a thin light border; only a 14 × 8 hole is empty: the full 20 × 10 tag cannot fit
    // there, a smaller one can.
    const inside = (x: number, y: number) => x >= 3 && x < 97 && y >= 3 && y < 77;
    const dark = (x: number, y: number) => inside(x, y) && !(x >= 60 && x < 74 && y >= 60 && y < 68);
    const detail = detailFor(100, 80, dark);
    const placed = placeTag(detail, 100, 80, 3, (scale) => ({ width: Math.round(20 * scale), height: Math.round(10 * scale) }));
    expect(placed?.scale).toBeLessThan(1);
    expect(placed!.spot.x).toBeGreaterThanOrEqual(60);
    expect(placed!.spot.y).toBeGreaterThanOrEqual(60);
  });

  it("keeps full size, leaning bottom right, on a plain picture", () => {
    const detail = detailFor(100, 80, () => false);
    const placed = placeTag(detail, 100, 80, 2, () => ({ width: 20, height: 10 }));
    expect(placed).toEqual({ spot: { x: 78, y: 68, covered: 0, score: 0 }, scale: 1 });
  });

  it("never lets the tag touch a slipper when a smaller tag fits beside it", () => {
    // A wide slipper across the middle, open ground above and below it only 9 cells tall: the full 20 × 10 tag would
    // overlap the slipper; a smaller one fits clear of it.
    const dark = (x: number, y: number) => y >= 12 && y < 68 && x >= 3 && x < 97;
    const detail = detailFor(100, 80, dark);
    const placed = placeTag(detail, 100, 80, 1, (scale) => ({ width: Math.round(20 * scale), height: Math.round(10 * scale) }));
    expect(placed!.spot.covered).toBe(0);
    expect(placed!.scale).toBeLessThan(1);
  });

  it("puts the badge flush in the bottom right corner when it is clear, like the company's posters", () => {
    const dark = (x: number, y: number) => x >= 20 && x < 60 && y >= 20 && y < 60;
    const placed = placeBadge(detailFor(100, 80, dark), 100, 80, 2, () => ({ width: 20, height: 10 }));
    expect(placed).toMatchObject({ corner: "bottom-right", scale: 1, spot: { x: 80, y: 70, covered: 0 } });
  });

  it("takes another clear corner, then clear space, never covering a slipper", () => {
    // Something in the bottom right corner: the bottom left is clear.
    const busyRight = (x: number, y: number) => x >= 70 && y >= 55;
    expect(placeBadge(detailFor(100, 80, busyRight), 100, 80, 2, () => ({ width: 20, height: 10 }))?.corner).toBe("bottom-left");
    // Every corner taken, the middle clear: the badge goes in the middle, on its own.
    const corners = (x: number, y: number) => (x < 15 || x >= 85) && (y < 12 || y >= 68);
    const placed = placeBadge(detailFor(100, 80, corners), 100, 80, 2, () => ({ width: 20, height: 10 }));
    expect(placed?.corner).toBeNull();
    expect(placed?.spot.covered).toBe(0);
  });

  it("finds no place for a tag bigger than the picture", () => {
    expect(emptiestSpot(detailFor(10, 10, () => false), 10, 10, 20, 5, 0)).toBeNull();
  });
});
