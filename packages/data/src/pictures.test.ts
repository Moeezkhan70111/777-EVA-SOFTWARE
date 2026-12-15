import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { PictureRefused } from "./database/pictures.js";

// The Pictures page (owner, 29 Nov 2026): a picture is named and given a kind (With rate, Without rate, Poster), found by
// name, renamed, removed (marked, never deleted), and this computer notes which pictures' files it has uploaded.

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-pictures-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "pictures.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  return { db, cleanup: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const sha = "a".repeat(64);
const picture = (name: string, kind: "WITH_RATE" | "WITHOUT_RATE" | "POSTER") => ({
  id: crypto.randomUUID(), name, kind, mimeType: "image/jpeg" as const, sizeBytes: 120_000, width: 1200, height: 900, sha256: sha,
});

test("a picture is kept with its name, kind and file paths, found by name and by kind, newest first", () => {
  const f = fixture();
  try {
    const first = f.db.addPicture(picture("  evr gents   rate list ", "WITH_RATE"), "owner");
    assert.equal(first.name, "evr gents rate list");
    assert.equal(first.filePath, `${first.id}.jpg`);
    assert.equal(first.thumbPath, `${first.id}.thumb.jpg`);
    f.db.addPicture(picture("EVR LADIES", "WITHOUT_RATE"), "owner");
    f.db.addPicture(picture("EID POSTER", "POSTER"), "owner");
    assert.equal(f.db.listPictures().length, 3);
    assert.deepEqual(f.db.listPictures({ kind: "POSTER" }).map((p) => p.name), ["EID POSTER"]);
    assert.deepEqual(f.db.listPictures({ search: "EVR" }).map((p) => p.name).sort(), ["EVR LADIES", "evr gents rate list"]);
    assert.deepEqual(f.db.listPictures({ search: "evr", kind: "WITH_RATE" }).map((p) => p.name), ["evr gents rate list"]);
  } finally { f.cleanup(); }
});

test("a picture is refused, in words, with no name, a wrong kind or type, or too large", () => {
  const f = fixture();
  try {
    assert.throws(() => f.db.addPicture(picture("  ", "POSTER"), null), /picture's name/);
    assert.throws(() => f.db.addPicture({ ...picture("X", "POSTER"), kind: "OTHER" as never }, null), /Colors, With rate or Poster/);
    assert.throws(() => f.db.addPicture({ ...picture("X", "POSTER"), mimeType: "image/gif" as never }, null), /JPG, PNG or WEBP/);
    assert.throws(() => f.db.addPicture({ ...picture("X", "POSTER"), sizeBytes: 16 * 1024 * 1024 }, null), /larger than 15 MB/);
    assert.throws(() => f.db.addPicture({ ...picture("X", "POSTER"), id: "not-an-id" }, null), PictureRefused);
    assert.equal(f.db.listPictures().length, 0);
  } finally { f.cleanup(); }
});

// Owner, 29 Nov 2026: "one article has multiple pictures ... see the other images of same article".
test("a picture says which article it shows, kept upper-case; set later or cleared; and found by it", () => {
  const f = fixture();
  try {
    const one = f.db.addPicture({ ...picture("HUGO FRONT", "POSTER"), article: "  hugo " }, "owner");
    assert.equal(one.article, "HUGO");
    const two = f.db.addPicture(picture("HUGO SIDE", "WITH_RATE"), "owner");
    assert.equal(two.article, null);
    assert.equal(f.db.setPictureArticle(two.id, "Hugo").article, "HUGO");
    f.db.addPicture(picture("EID SALE", "POSTER"), "owner");
    assert.deepEqual(f.db.listPictures({ search: "hug" }).map((p) => p.name).sort(), ["HUGO FRONT", "HUGO SIDE"]);
    assert.equal(f.db.setPictureArticle(two.id, "  ").article, null);
    assert.throws(() => f.db.setPictureArticle(two.id, "X".repeat(41)), /at most 40/);
    f.db.createProduct({ article: "SK6", color: "BLACK", size: "7/10", sellingPrice: 530, status: "ACTIVE" });
    assert.deepEqual(f.db.listPictureArticles(), ["SK6"]);
    // The viewer's article panel (2 Dec 2026): Product Master's colours of the article, none for an unknown one.
    assert.deepEqual(f.db.getPictureArticleInfo("sk6").colours, ["BLACK"]);
    // Each size's selling price, in paisa, for a Colors picture's priced copy (14 Dec 2026).
    assert.deepEqual(f.db.getPictureArticleInfo("sk6").prices, [{ size: "7/10", sellingPricePaisa: 53_000 }]);
    assert.deepEqual(f.db.getPictureArticleInfo("HUGO"), { groupName: null, colours: [], prices: [] });
  } finally { f.cleanup(); }
});

test("renamed in place, removed by marking, and the uploads noted once", () => {
  const f = fixture();
  try {
    const added = f.db.addPicture(picture("OLD NAME", "POSTER"), "owner");
    assert.equal(f.db.renamePicture(added.id, "NEW NAME").name, "NEW NAME");
    assert.throws(() => f.db.renamePicture(added.id, " "), /picture's name/);
    assert.deepEqual(f.db.picturesToUpload().map((p) => p.id), [added.id]);
    f.db.markPictureUploaded(added.id);
    f.db.markPictureUploaded(added.id);
    assert.deepEqual(f.db.picturesToUpload(), []);
    f.db.removePicture(added.id, "owner");
    assert.equal(f.db.getPicture(added.id), null);
    assert.equal(f.db.listPictures().length, 0);
    assert.equal(Number((f.db.db.prepare("SELECT COUNT(*) AS n FROM pictures WHERE deleted_at IS NOT NULL").get() as { n: number }).n), 1, "the row stays");
    assert.throws(() => f.db.removePicture(added.id, "owner"), /no longer here/);
  } finally { f.cleanup(); }
});

// Owner, 2 Dec 2026: "make a way so that i can set an image as a thumbnail and it does not show in image sliders or
// anywhere else". One thumbnail per article, which needs an article; the old one becomes an ordinary picture again.
test("an article has at most one thumbnail: set on upload or later, the old one returns with its kind, and it needs an article", () => {
  const f = fixture();
  try {
    const front = f.db.addPicture({ ...picture("HUGO FRONT", "WITH_RATE"), article: "hugo", isThumbnail: true }, "owner");
    assert.equal(front.isThumbnail, true);
    const side = f.db.addPicture({ ...picture("HUGO SIDE", "POSTER"), article: "HUGO", isThumbnail: true }, "owner");
    assert.equal(side.isThumbnail, true);
    assert.equal(f.db.getPicture(front.id)?.isThumbnail, false);
    assert.equal(f.db.getPicture(front.id)?.kind, "WITH_RATE");

    assert.equal(f.db.setPictureThumbnail(front.id, true).isThumbnail, true);
    assert.equal(f.db.getPicture(side.id)?.isThumbnail, false);
    assert.equal(f.db.setPictureThumbnail(front.id, false).isThumbnail, false);
    assert.deepEqual(f.db.listPictures().filter((p) => p.isThumbnail), []);

    // A thumbnail needs an article: refused on upload and later; given no article, it stops being one.
    assert.throws(() => f.db.addPicture({ ...picture("POSTER", "POSTER"), isThumbnail: true }, "owner"), PictureRefused);
    const plain = f.db.addPicture(picture("EID", "POSTER"), "owner");
    assert.throws(() => f.db.setPictureThumbnail(plain.id, true), PictureRefused);
    f.db.setPictureThumbnail(side.id, true);
    assert.equal(f.db.setPictureArticle(side.id, null).isThumbnail, false);

    // Moved to another article, a thumbnail becomes that article's, and the one there an ordinary picture.
    const sk6 = f.db.addPicture({ ...picture("SK6", "WITH_RATE"), article: "SK6", isThumbnail: true }, "owner");
    f.db.setPictureThumbnail(front.id, true);
    assert.equal(f.db.setPictureArticle(front.id, "sk6").isThumbnail, true);
    assert.equal(f.db.getPicture(sk6.id)?.isThumbnail, false);
  } finally {
    f.cleanup();
  }
});
