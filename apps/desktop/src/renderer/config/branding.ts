// The company's brand assets — one place to change them. The files live in
// src/renderer/assets/branding and are copied to dist by scripts/build-renderer.mjs.

/** The 777 SEVEN logo: a transparent PNG, so it sits on any light background without a box. */
export const BRAND_LOGO_URL = "./assets/branding/logo.png";

/**
 * The logo for dark grounds (the navy sidebar): white 777, blue SEVEN, transparent background.
 * Made from logo-white.png.jpeg by keying out its black background and cropping to the mark.
 */
export const BRAND_LOGO_WHITE_URL = "./assets/branding/logo-white.png";

/**
 * The logo's colours for print-outs (standalone HTML cannot read theme.css). BLUE is the "SEVEN" of the logo, read from
 * logo.png; DEEP is the same blue darkened so small white text on it stays readable; TINT is it washed out, for heads.
 */
export const BRAND_PRINT_COLOURS = {
  blue: "#0098FB",
  deep: "#0070BA",
  tint: "#E2F2FE",
  line: "#7DB9E3",
  ink: "#0B2A40",
  /** The store's own stock PDFs (owner, 2 Jan 2027): navy bars with white words, a pale head row, soft grey-blue lines. */
  navy: "#245A8E",
  head: "#EAF1F8",
  grid: "#C9D6E3",
  text: "#243447",
} as const;
