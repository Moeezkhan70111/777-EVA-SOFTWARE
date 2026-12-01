import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PictureRecord, SqliteDatabase } from "@erp/data";
import type { PictureStore } from "@erp/sync";
import { hasPictureFile, readPictureDataUrl, syncPictureFiles, writePictureFile } from "./pictureFiles";

// The Pictures page's files (29 Nov 2026): the computer that added a picture uploads its file and thumbnail; every other
// computer downloads a picture it does not have, or waits for the next pass when the store does not have it yet.

const dirs: string[] = [];
const dataRoot = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-picture-files-")); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const record = (id: string): PictureRecord => ({
  id, name: `PICTURE ${id}`, kind: "POSTER", article: null, isThumbnail: false, mimeType: "image/png", sizeBytes: 3, width: 1, height: 1, sha256: "c".repeat(64),
  filePath: `${id}.png`, thumbPath: `${id}.thumb.jpg`, createdBy: "owner", createdAt: "2026-11-29T00:00:00.000Z",
});

/** The database, as far as the file mover sees it: the pictures not yet in the store, and the note that one is. */
const fakeDb = (records: PictureRecord[]) => {
  const uploaded = new Set<string>();
  return {
    uploaded,
    db: { picturesToUpload: () => records.filter((r) => !uploaded.has(r.id)), markPictureUploaded: (id: string) => { uploaded.add(id); } } as unknown as SqliteDatabase,
  };
};

/** The cloud's picture store, in memory. */
const fakeStore = () => {
  const objects = new Map<string, Uint8Array>();
  const store = {
    upload: async (name: string, bytes: Uint8Array) => { objects.set(name, new Uint8Array(bytes)); },
    download: async (name: string) => (objects.has(name) ? { found: true as const, bytes: objects.get(name) as Uint8Array } : { found: false as const }),
  } as unknown as PictureStore;
  return { store, objects };
};

describe("picture files", () => {
  it("the computer that added a picture uploads its file and thumbnail, once", async () => {
    const root = dataRoot();
    const picture = record("p1");
    writePictureFile(root, picture.filePath, new Uint8Array([1, 2, 3]));
    writePictureFile(root, picture.thumbPath, new Uint8Array([4]));
    const { db, uploaded } = fakeDb([picture]);
    const { store, objects } = fakeStore();
    expect(await syncPictureFiles(db, store, root)).toEqual({ uploaded: 1, downloaded: 0, failed: [] });
    expect([...objects.keys()].sort()).toEqual(["p1.png", "p1.thumb.jpg"]);
    expect(uploaded.has("p1")).toBe(true);
    expect(await syncPictureFiles(db, store, root)).toEqual({ uploaded: 0, downloaded: 0, failed: [] });
  });

  it("another computer downloads it, or waits while the store does not have it yet", async () => {
    const root = dataRoot();
    const picture = record("p2");
    const { db, uploaded } = fakeDb([picture]);
    const { store, objects } = fakeStore();
    expect(await syncPictureFiles(db, store, root)).toEqual({ uploaded: 0, downloaded: 0, failed: [] });
    expect(uploaded.has("p2")).toBe(false);
    objects.set("p2.png", new Uint8Array([9, 9]));
    objects.set("p2.thumb.jpg", new Uint8Array([8]));
    expect(await syncPictureFiles(db, store, root)).toEqual({ uploaded: 0, downloaded: 1, failed: [] });
    expect(hasPictureFile(root, "p2.png") && hasPictureFile(root, "p2.thumb.jpg")).toBe(true);
    expect(readPictureDataUrl(root, "p2.png", "image/png")).toBe("data:image/png;base64,CQk=");
    expect(uploaded.has("p2")).toBe(true);
  });

  it("a store that fails is reported and tried again later, never thrown", async () => {
    const root = dataRoot();
    const picture = record("p3");
    writePictureFile(root, picture.filePath, new Uint8Array([1]));
    writePictureFile(root, picture.thumbPath, new Uint8Array([2]));
    const { db, uploaded } = fakeDb([picture]);
    const store = { upload: async () => { throw new Error("offline"); }, download: async () => ({ found: false }) } as unknown as PictureStore;
    const result = await syncPictureFiles(db, store, root);
    expect(result.uploaded).toBe(0);
    expect(result.failed[0]).toContain("offline");
    expect(uploaded.has("p3")).toBe(false);
  });
});
