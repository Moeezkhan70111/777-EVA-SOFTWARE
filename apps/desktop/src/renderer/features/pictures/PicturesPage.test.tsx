import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";
import type { Picture } from "../../types/desktopApi";
import { PicturesPage } from "./PicturesPage";

// Owner, 29 Nov 2026: "make a card named pictures. inside that make a way to upload an image. set its name. add a search
// bar to search that image. make filters buttons for (With rate, without rate, Posters) user can click on image to
// magnify it".

vi.mock("./imageFile", async (original) => ({
  ...(await original<typeof import("./imageFile")>()),
  readChosenPicture: vi.fn(async () => ({
    dataUrl: "data:image/png;base64,AAA=", thumbDataUrl: "data:image/jpeg;base64,BBB=", mimeType: "image/png", sizeBytes: 2048, width: 800, height: 600, suggestedName: "EVR GENTS",
  })),
}));

const words = copy.pictures;
const picture = (id: string, name: string, kind: Picture["kind"], article: string | null = null): Picture => ({ id, name, kind, article, isThumbnail: false, mimeType: "image/png", sizeBytes: 2048, width: 800, height: 600, createdBy: "owner", createdAt: `2026-11-29T0${id}:00:00.000Z` });
const ROWS = [picture("1", "EVR GENTS RATE LIST", "WITH_RATE"), picture("2", "EVR LADIES", "WITHOUT_RATE"), picture("3", "EID POSTER", "POSTER"),
  picture("4", "HUGO FRONT", "POSTER", "HUGO"), picture("5", "HUGO SIDE", "WITH_RATE", "HUGO")];

let api: Record<string, ReturnType<typeof vi.fn>>;

const show = (writes = true, rows: Picture[] = ROWS) => {
  api = {
    listPictures: vi.fn(async () => ({ accepted: true, value: rows })),
    listPictureArticles: vi.fn(async () => ({ accepted: true, value: ["HUGO", "SK6"] })),
    getPictureArticleInfo: vi.fn(async () => ({ accepted: true, value: { groupName: "EVA SLIPPERS", colours: ["BLACK", "BROWN"] } })),
    setPictureArticle: vi.fn(async (id: string, article: string) => ({ accepted: true, value: { ...rows.find((row) => row.id === id), article: article.toUpperCase() } })),
    getPictureImage: vi.fn(async (_id: string, size: string) => ({ accepted: true, value: `data:image/jpeg;base64,${size}` })),
    addPicture: vi.fn(async (input: { name: string; kind: Picture["kind"] }) => ({ accepted: true, value: picture("9", input.name, input.kind) })),
    renamePicture: vi.fn(async (id: string, name: string) => ({ accepted: true, value: { ...rows.find((row) => row.id === id), name } })),
    removePicture: vi.fn(async () => ({ accepted: true, value: undefined })),
    setPictureThumbnail: vi.fn(async (id: string, isThumbnail: boolean) => ({ accepted: true, value: { ...rows.find((row) => row.id === id), isThumbnail } })),
    getWriteLeases: vi.fn(async () => [{ domain: "MASTER_DATA", canWrite: writes, reason: writes ? null : "HELD_ELSEWHERE", holderLabel: writes ? null : "PC 1" }]),
  };
  Object.defineProperty(window, "desktop", { value: { versions: {}, api }, configurable: true });
  render(<NotificationsProvider><PicturesPage /></NotificationsProvider>);
};

beforeEach(() => vi.clearAllMocks());

describe("Pictures", () => {
  // Owner's square card brief, 2 Dec 2026: one card per article, its count every picture of the article.
  it("shows one card per article with its count, counts each kind on its filter, and filters and searches", async () => {
    show();
    expect(await screen.findByRole("button", { name: words.openArticle("EID POSTER", 1) })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open / }).map((card) => card.getAttribute("aria-label")))
      .toEqual([words.openArticle("EVR GENTS RATE LIST", 1), words.openArticle("EVR LADIES", 1), words.openArticle("EID POSTER", 1), words.openArticle("HUGO", 2)]);
    const filters = screen.getByRole("radiogroup", { name: words.filters });
    expect(within(filters).getByRole("radio", { name: /All\s*5/ })).toBeChecked();
    fireEvent.click(within(filters).getByRole("radio", { name: /Posters\s*2/ }));
    expect(screen.getAllByRole("button", { name: /^Open / }).map((card) => card.getAttribute("aria-label"))).toEqual([words.openArticle("EID POSTER", 1), words.openArticle("HUGO", 2)]);
    fireEvent.click(within(filters).getByRole("radio", { name: /All/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: words.search }), { target: { value: "evr" } });
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Open / })).toHaveLength(2));
  });

  // Owner, 29 Nov 2026: "one article has multiple pictures ... see the other images of same article"; 2 Dec 2026: their
  // design — the article's group, its colours, kind tabs and a gallery beside the picture.
  it("shows the article's group, colours and gallery, even pictures the search hides, and opens one", async () => {
    show();
    fireEvent.change(await screen.findByRole("searchbox", { name: words.search }), { target: { value: "front" } });
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    const viewer = await screen.findByRole("dialog", { name: words.viewer("HUGO FRONT") });
    expect(api.getPictureArticleInfo).toHaveBeenCalledWith("HUGO");
    expect(await within(viewer).findByText("EVA SLIPPERS")).toBeInTheDocument();
    // Product Master's colours, each named; none is in these pictures' names, so none can be chosen.
    const colours = within(viewer).getByRole("radiogroup", { name: words.colours });
    expect(within(colours).getByRole("radio", { name: words.colourNone("BLACK") })).toBeDisabled();
    expect(within(colours).getByRole("radio", { name: words.colourNone("BROWN") })).toBeDisabled();
    const gallery = within(viewer).getByRole("region", { name: words.gallery(2) });
    expect(within(gallery).getAllByRole("button", { name: /^Open / }).map((b) => b.getAttribute("aria-label"))).toEqual([words.open("HUGO SIDE"), words.open("HUGO FRONT")]);
    fireEvent.click(within(gallery).getByRole("button", { name: words.open("HUGO SIDE") }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO SIDE") })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: words.next }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO FRONT") })).toBeInTheDocument();
    // All and each kind the article has (14 Dec 2026); Posters leaves HUGO SIDE out, so its first poster opens.
    const tabs = within(screen.getByRole("dialog")).getByRole("radiogroup", { name: words.filters });
    expect(within(tabs).getAllByRole("radio").map((tab) => tab.textContent)).toEqual(["All 2", "Posters 1"]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: words.open("HUGO SIDE") }));
    fireEvent.click(within(tabs).getByRole("radio", { name: /Posters/ }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO FRONT") })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: words.gallery(1) })).getAllByRole("button")).toHaveLength(1);
  });

  // Owner's gallery brief, 2 Dec 2026: a colour narrows the gallery to the pictures named with it; ‹ › go through those only.
  it("narrows the gallery by a colour written in the pictures' names, and All colours brings every picture back", async () => {
    const rows = [picture("1", "HUGO BLACK FRONT", "WITH_RATE", "HUGO"), picture("2", "HUGO BROWN", "WITH_RATE", "HUGO"),
      picture("3", "HUGO BLACK SIDE", "POSTER", "HUGO"), picture("4", "HUGO TOP", "WITH_RATE", "HUGO")];
    show(true, rows);
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 4) }));
    const viewer = await screen.findByRole("dialog");
    const colours = await within(viewer).findByRole("radiogroup", { name: words.colours });
    expect(within(colours).getByRole("radio", { name: words.allColours })).toBeChecked();
    fireEvent.click(within(colours).getByRole("radio", { name: words.colourOption("BLACK", 2) }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO BLACK FRONT") })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: words.gallery(2) })).getAllByRole("button").map((b) => b.getAttribute("aria-label")))
      .toEqual([words.open("HUGO BLACK FRONT"), words.open("HUGO BLACK SIDE")]);
    fireEvent.click(screen.getByRole("button", { name: words.next }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO BLACK SIDE") })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: words.next })).toBeNull();
    // The tab counts follow the colour.
    expect(within(within(screen.getByRole("dialog")).getByRole("radiogroup", { name: words.filters })).getAllByRole("radio").map((tab) => tab.textContent)).toEqual(["All 2", "Posters 1"]);
    fireEvent.click(within(colours).getByRole("radio", { name: words.allColours }));
    expect(screen.getByRole("region", { name: words.gallery(4) })).toBeInTheDocument();
  });

  // Owner, 14 Dec 2026: the price from the Product List, colours by name, each gallery tile's kind, no second full-screen button.
  it("shows the article's price for each size, its colours by name, and each gallery picture's kind", async () => {
    show();
    api.getPictureArticleInfo.mockResolvedValue({ accepted: true, value: { groupName: "EVR GENTS", colours: ["BLACK"], prices: [{ size: "6-10", sellingPricePaisa: 62_000 }, { size: "11-13", sellingPricePaisa: 65_000 }] } });
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    const viewer = await screen.findByRole("dialog");
    const prices = await within(viewer).findByRole("region", { name: words.priceBySize });
    expect(within(prices).getAllByRole("definition").map((price) => price.textContent)).toEqual(["Rs 620", "Rs 650"]);
    expect(within(prices).getAllByRole("term").map((size) => size.textContent)).toEqual(["6-10", "11-13"]);
    expect(within(within(viewer).getByRole("radiogroup", { name: words.colours })).getByText("BLACK")).toBeInTheDocument();
    const gallery = within(viewer).getByRole("region", { name: words.gallery(2) });
    expect(within(gallery).getByText(words.kind1.POSTER)).toBeInTheDocument();
    expect(within(gallery).getByText(words.kind1.WITH_RATE)).toBeInTheDocument();
    expect(within(viewer).getAllByRole("button", { name: words.fullScreen })).toHaveLength(1);
  });

  // Owner, 14 Dec 2026: "clicking colors and with rate shows me thumbnail"; 16 Dec 2026: only All and Posters are offered.
  it("offers only All and Posters, and a page filtered to Posters opens the article's posters", async () => {
    show(true, [{ ...picture("9", "HUGO COVER", "WITHOUT_RATE", "HUGO"), isThumbnail: true }, ...ROWS]);
    const filters = within(await screen.findByRole("radiogroup", { name: words.filters }));
    expect(filters.getAllByRole("radio").map((radio) => radio.textContent?.replace(/\d+ pictures?/g, "").trim())).toEqual([words.kinds.ALL, words.kinds.POSTER]);
    fireEvent.click(filters.getByRole("radio", { name: /Posters/ }));
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    const viewer = await screen.findByRole("dialog", { name: words.viewer("HUGO FRONT") });
    const tabs = within(viewer).getByRole("radiogroup", { name: words.filters });
    expect(within(tabs).getByRole("radio", { name: /Posters/ })).toBeChecked();
    expect(within(tabs).getAllByRole("radio").map((tab) => tab.textContent)).toEqual(["All 2", "Posters 1"]);
  });

  it("gives a picture its article from the viewer", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("EID POSTER", 1) }));
    const viewer = await screen.findByRole("dialog");
    fireEvent.click(within(viewer).getByRole("button", { name: words.moreActions }));
    fireEvent.click(within(viewer).getByRole("menuitem", { name: words.setArticle }));
    fireEvent.change(within(viewer).getByLabelText(words.article), { target: { value: "hugo" } });
    await act(async () => { fireEvent.click(within(viewer).getByRole("button", { name: words.renameSave })); });
    expect(api.setPictureArticle).toHaveBeenCalledWith("3", "hugo");
  });

  // A card opens on its cover: with All, the article's first picture that is not a poster.
  it("opens an article on its cover, goes full screen, zooms, moves to the other picture, and leaves with Escape", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    const viewer = await screen.findByRole("dialog", { name: words.viewer("HUGO SIDE") });
    expect(await within(viewer).findByRole("img", { name: "HUGO SIDE" })).toHaveAttribute("src", "data:image/jpeg;base64,full");
    fireEvent.click(within(viewer).getAllByRole("button", { name: words.fullScreen })[0]!);
    expect(within(viewer).queryByRole("complementary")).toBeNull();
    fireEvent.click(within(viewer).getByRole("button", { name: words.zoomIn }));
    expect(within(viewer).getByText("150%")).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole("button", { name: words.next }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO FRONT") })).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("complementary")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // Owner, 16 Dec 2026: no name field; the name is ARTICLE_KIND (SK6_COLORS, SK6_POSTER, SK6_THUMBNAIL), and With rate
  // is not offered — the price is drawn from the Product List.
  it("uploads a picture named after its article and kind, numbered when the name is taken, and never asks With rate", async () => {
    show(true, [...ROWS, picture("8", "HUGO_POSTER", "POSTER", "HUGO")]);
    fireEvent.click(await screen.findByRole("button", { name: words.uploadLabel }));
    const file = new File([new Uint8Array([1])], "evr_gents.png", { type: "image/png" });
    await act(async () => { fireEvent.change(document.getElementById("picture-file") as HTMLInputElement, { target: { files: [file] } }); });
    expect(screen.queryByLabelText(words.name)).toBeNull();
    expect(screen.queryByRole("radio", { name: words.kind1.WITH_RATE })).toBeNull();
    fireEvent.change(screen.getByLabelText(words.articleOptional), { target: { value: "hugo" } });
    fireEvent.click(screen.getByRole("radio", { name: words.kind1.POSTER }));
    expect(screen.getByText(words.savedAs("HUGO_POSTER"))).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: words.save })); });
    expect(api.addPicture).toHaveBeenCalledWith(expect.objectContaining({ name: "HUGO_POSTER_2", kind: "POSTER", article: "hugo", mimeType: "image/png", width: 800, height: 600 }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows pictures where they are not written, with no upload and no rename or remove", async () => {
    show(false);
    await screen.findByRole("radiogroup", { name: words.filters });
    expect(screen.queryByRole("button", { name: words.uploadLabel })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("EID POSTER", 1) }));
    const viewer = await screen.findByRole("dialog");
    expect(within(viewer).queryByRole("button", { name: words.moreActions })).toBeNull();
    expect(within(viewer).queryByRole("button", { name: words.rename })).toBeNull();
  });

  // Owner, 13 Dec 2026: "if the image is thumbnail it should be shown after clicking the card of that article".
  // Owner, 14 Dec 2026: "the thumbnail image should not be shown here. only colors and with rate".
  it("shows an article's thumbnail as its cover only: not counted, searched, filtered or in the gallery", async () => {
    const rows = [{ ...picture("9", "HUGO COVER", "POSTER", "HUGO"), isThumbnail: true }, ...ROWS];
    show(true, rows);
    const card = await screen.findByRole("button", { name: words.openArticle("HUGO", 2) });
    await waitFor(() => expect(api.getPictureImage).toHaveBeenCalledWith("9", "thumb"));
    expect(within(screen.getByRole("radiogroup", { name: words.filters })).getByRole("radio", { name: /Posters\s*2/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: words.search }), { target: { value: "cover" } });
    expect(await screen.findByText(words.noMatchTitle)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: words.search }), { target: { value: "" } });
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    expect(card).toBeTruthy();
    const viewer = await screen.findByRole("dialog", { name: words.viewer("HUGO SIDE") });
    const gallery = within(viewer).getByRole("region", { name: words.gallery(2) });
    expect(within(gallery).queryByRole("button", { name: words.open("HUGO COVER") })).toBeNull();
  });

  it("makes the open picture the thumbnail from the menu, keeps it open, and can stop using it", async () => {
    const rows = [{ ...picture("9", "HUGO COVER", "POSTER", "HUGO"), isThumbnail: true }, ...ROWS];
    show(true, rows);
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    const viewer = await screen.findByRole("dialog", { name: words.viewer("HUGO SIDE") });
    fireEvent.click(within(viewer).getByRole("button", { name: words.moreActions }));
    await act(async () => { fireEvent.click(within(viewer).getByRole("menuitem", { name: new RegExp(words.setThumbnail) })); });
    expect(api.setPictureThumbnail).toHaveBeenCalledWith("5", true);
    // The new thumbnail leaves the gallery, so the viewer moves to the article's other picture.
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO FRONT") })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: words.moreActions }));
    await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("menuitem", { name: new RegExp(words.clearThumbnail) })); });
    expect(api.setPictureThumbnail).toHaveBeenLastCalledWith("9", false);
  });

  // Owner, 16 Dec 2026: a plain menu (no lines under the labels), Remove image, and Delete article for all its pictures.
  it("keeps the ⋯ menu plain, with Remove image and Delete article apart, each confirmed in the app's own dialog", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("HUGO", 2) }));
    const viewer = await screen.findByRole("dialog", { name: words.viewer("HUGO SIDE") });
    fireEvent.click(within(viewer).getByRole("button", { name: words.moreActions }));
    expect(within(viewer).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      words.rename, words.changeArticle, words.setThumbnail, words.remove, words.deleteArticle,
    ]);
    expect(viewer.querySelector(".rm-action-menu-hint, .rm-action-menu-heading")).toBeNull();

    fireEvent.click(within(viewer).getByRole("menuitem", { name: words.remove }));
    expect(await screen.findByRole("dialog", { name: words.confirmRemoveTitle })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: copy.common.cancel }));
    expect(await screen.findByRole("dialog", { name: words.viewer("HUGO SIDE") })).toBeInTheDocument();
    expect(api.removePicture).not.toHaveBeenCalled();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: words.moreActions }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("menuitem", { name: words.deleteArticle }));
    const confirm = await screen.findByRole("dialog", { name: words.confirmDeleteTitle("HUGO") });
    await act(async () => { fireEvent.click(within(confirm).getByRole("button", { name: words.deleteConfirm })); });
    expect(api.removePicture.mock.calls.map(([id]) => id)).toEqual(["4", "5"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers the thumbnail on upload only with an article, and sends it", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: words.uploadLabel }));
    const file = new File([new Uint8Array([1])], "hugo.png", { type: "image/png" });
    await act(async () => { fireEvent.change(document.getElementById("picture-file") as HTMLInputElement, { target: { files: [file] } }); });
    expect(screen.getByRole("checkbox", { name: words.useAsThumbnail })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(words.articleOptional), { target: { value: "HUGO" } });
    expect(screen.getByRole("group", { name: words.kind })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: words.useAsThumbnail }));
    // A thumbnail is not asked what it is (owner, 14 Dec 2026): it is kept as a colours picture, with no priced copy.
    expect(screen.queryByRole("group", { name: words.kind })).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: words.save })); });
    expect(api.addPicture).toHaveBeenCalledTimes(1);
    expect(api.addPicture).toHaveBeenCalledWith(expect.objectContaining({ article: "HUGO", isThumbnail: true, kind: "WITHOUT_RATE" }));
  });

  it("keeps a card for an article that has only a thumbnail, which opens the thumbnail so it can be changed", async () => {
    show(true, [{ ...picture("9", "SK6 COVER", "WITH_RATE", "SK6"), isThumbnail: true }, ...ROWS]);
    fireEvent.click(await screen.findByRole("button", { name: words.openArticle("SK6", 1) }));
    const viewer = await screen.findByRole("dialog", { name: words.viewer("SK6 COVER") });
    fireEvent.click(within(viewer).getByRole("button", { name: words.moreActions }));
    expect(within(viewer).getByRole("menuitem", { name: new RegExp(words.clearThumbnail) })).toBeInTheDocument();
    expect(within(viewer).queryByRole("menuitem", { name: new RegExp(words.setThumbnail) })).toBeNull();
  });
});
