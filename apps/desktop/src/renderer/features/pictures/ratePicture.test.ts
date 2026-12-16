import { describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import type { DesktopApi } from "../../types/desktopApi";
import { addRateCopy, followArticle, pricesOf, remakeRateCopy, rateCopyName, rateRows, sizePriceLines } from "./ratePicture";

// A Colors picture's priced copy (owner, 14 Dec 2026): the price comes from the Product List, in paisa until it is words.

describe("the price tag's words", () => {
  // Owner, 16 Dec 2026: "the size hierarchy is this 10/12, 7/10, 4/6, 1/3, 11/13, 8/10".
  it("lists every size with its own price in the store's size order, even when they cost the same", () => {
    const sizes = ["8/10", "1/3", "11/13", "4/6", "10/12", "7/10"].map((size) => ({ size, sellingPricePaisa: 45_000 }));
    expect(sizePriceLines(sizes).map((line) => line.size)).toEqual(["10/12", "7/10", "4/6", "1/3", "11/13", "8/10"]);
    expect(sizePriceLines(sizes).every((line) => line.price === "Rs 450")).toBe(true);
  });

  it("never turns many sizes into a range, shows paisa only when there are some, and nothing when none has a price", () => {
    const many = [1, 2, 3, 4, 5, 6].map((n) => ({ size: `S${n}`, sellingPricePaisa: 40_000 + n * 1_000 }));
    expect(sizePriceLines(many).map((line) => line.price)).toEqual(["Rs 410", "Rs 420", "Rs 430", "Rs 440", "Rs 450", "Rs 460"]);
    expect(sizePriceLines([{ size: "11-13", sellingPricePaisa: 47_550 }])).toEqual([{ size: "11-13", price: "Rs 475.50" }]);
    expect(sizePriceLines([])).toEqual([]);
  });

  it("keeps only well-formed prices from a reply", () => {
    expect(pricesOf({ prices: [{ size: "6-10", sellingPricePaisa: 45_000 }, { size: "X", sellingPricePaisa: 0 }, { size: 7, sellingPricePaisa: 1 }, null] })).toEqual([
      { size: "6-10", sellingPricePaisa: 45_000 },
    ]);
    expect(pricesOf({ groupName: "EVA" })).toEqual([]);
    expect(pricesOf(null)).toEqual([]);
  });

  // Owner's SK59 poster, 15 Dec 2026: SIZE | RATE, the rate without Rs; since 16 Dec in the store's size order.
  it("writes the badge's rows in the store's size order, each rate without Rs", () => {
    expect(rateRows([{ size: "1/3", sellingPricePaisa: 42_050 }, { size: "7/10", sellingPricePaisa: 58_000 }, { size: "10/12 (XL)", sellingPricePaisa: 63_000 }])).toEqual([
      { size: "10/12 (XL)", rate: "630" },
      { size: "7/10", rate: "580" },
      { size: "1/3", rate: "420.50" },
    ]);
  });

  it("names the copy after the picture, within the longest name allowed", () => {
    expect(rateCopyName(" HUGO BLACK ")).toBe("HUGO BLACK RATE");
    expect(rateCopyName("A".repeat(80))).toHaveLength(80);
  });
});

describe("making the copy", () => {
  it("makes nothing, and says why, when the article has no price in the Product List", async () => {
    const addPicture = vi.fn();
    const api = {
      getPictureArticleInfo: vi.fn(async () => ({ accepted: true, value: { groupName: null, colours: [], prices: [] } })),
      addPicture,
    } as unknown as DesktopApi;
    expect(await addRateCopy(api, { name: "HUGO BLACK", article: "hugo", dataUrl: "data:image/png;base64,x" })).toEqual({
      made: false,
      reason: copy.pictures.rateCopyNoPrice("HUGO"),
    });
    expect(addPicture).not.toHaveBeenCalled();
  });

  it("drawing again keeps the old copy when the new one cannot be made", async () => {
    const removePicture = vi.fn();
    const api = {
      getPictureImage: vi.fn(async () => ({ accepted: true, value: "data:image/png;base64,x" })),
      listPictures: vi.fn(async () => ({ accepted: true, value: [{ id: "old", name: "HUGO BLACK RATE" }] })),
      getPictureArticleInfo: vi.fn(async () => ({ accepted: true, value: { groupName: null, colours: [], prices: [] } })),
      addPicture: vi.fn(),
      removePicture,
    } as unknown as DesktopApi;
    const picture = { id: "p1", name: "HUGO BLACK", article: "HUGO", kind: "WITHOUT_RATE" } as Parameters<typeof remakeRateCopy>[1];
    expect(await remakeRateCopy(api, picture)).toEqual({ made: false, reason: copy.pictures.rateCopyNoPrice("HUGO") });
    expect(removePicture).not.toHaveBeenCalled();
  });

  it("a priced copy moved to another article takes its Colors picture with it and asks that article for its price", async () => {
    const source = { id: "src", name: "HUGO BLACK", article: "SK12", kind: "WITHOUT_RATE", isThumbnail: false };
    const priced = { id: "old", name: "HUGO BLACK RATE", article: "SK12", kind: "WITH_RATE", isThumbnail: false };
    const setPictureArticle = vi.fn(async (_id: string, article: string) => ({ accepted: true, value: { ...source, article } }));
    const getPictureArticleInfo = vi.fn(async () => ({ accepted: true, value: { groupName: null, colours: [], prices: [] } }));
    const api = {
      setPictureArticle,
      getPictureImage: vi.fn(async () => ({ accepted: true, value: "data:image/png;base64,x" })),
      listPictures: vi.fn(async () => ({ accepted: true, value: [priced] })),
      getPictureArticleInfo,
      addPicture: vi.fn(),
      removePicture: vi.fn(),
    } as unknown as DesktopApi;
    type P = Parameters<typeof followArticle>[1];
    const outcome = await followArticle(api, priced as P, "SK6", [source, priced] as P[]);
    expect(setPictureArticle).toHaveBeenCalledWith("src", "SK6");
    expect(getPictureArticleInfo).toHaveBeenCalledWith("SK6");
    expect(outcome).toEqual({ made: false, reason: copy.pictures.rateCopyNoPrice("SK6") });
  });
});
