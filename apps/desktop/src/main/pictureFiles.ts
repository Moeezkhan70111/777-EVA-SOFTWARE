// THE PICTURES' FILES (owner, 29 Nov 2026: the Pictures page). Each computer keeps every picture and its thumbnail in its
// data folder (pictures/), so the page opens them offline. A picture's record travels as the PICTURE leased record; its
// files go through the cloud's picture store (PictureStore, cloud 045), once per sync pass:
//
//   the computer that added a picture   uploads its file and thumbnail, then notes it (picture_uploads)
//   every other computer                 downloads a picture whose files it does not have; one the store does not have
//                                        yet (still on its way up) is simply tried at the next pass
//
// A downloaded picture is noted as uploaded too: it is already in the store, so nothing here ever tries to put it there.
// Never throws: a file that cannot move now moves at a later pass, and the record is unaffected.

import fs from "node:fs";
import path from "node:path";
import type { PictureRecord, SqliteDatabase } from "@erp/data";
import type { PictureStore } from "@erp/sync";

/** At most this many pictures are fetched in one pass, so a new computer's first pass is not held up by all of them. */
const DOWNLOADS_PER_PASS = 25;

export const picturesDir = (dataRoot: string): string => path.join(dataRoot, "pictures");

const fileOf = (dataRoot: string, name: string): string => path.join(picturesDir(dataRoot), path.basename(name));

export const hasPictureFile = (dataRoot: string, name: string): boolean => fs.existsSync(fileOf(dataRoot, name));

/** Writes a file through a temporary name, so a half-written picture is never taken for a whole one. */
export const writePictureFile = (dataRoot: string, name: string, bytes: Uint8Array): void => {
  fs.mkdirSync(picturesDir(dataRoot), { recursive: true });
  const target = fileOf(dataRoot, name);
  const partial = `${target}.partial`;
  fs.writeFileSync(partial, bytes);
  fs.renameSync(partial, target);
};

/** The file as a data URL for the page, or null when it is not on this computer (yet). */
export const readPictureDataUrl = (dataRoot: string, name: string, mimeType: string): string | null => {
  const file = fileOf(dataRoot, name);
  if (!fs.existsSync(file)) return null;
  return `data:${mimeType};base64,${fs.readFileSync(file).toString("base64")}`;
};

export interface PictureFileSync {
  readonly uploaded: number;
  readonly downloaded: number;
  readonly failed: string[];
}

const upload = async (store: PictureStore, dataRoot: string, picture: PictureRecord): Promise<void> => {
  await store.upload(picture.filePath, fs.readFileSync(fileOf(dataRoot, picture.filePath)), picture.mimeType);
  await store.upload(picture.thumbPath, fs.readFileSync(fileOf(dataRoot, picture.thumbPath)), "image/jpeg");
};

/** True when both files are now on this computer. */
const download = async (store: PictureStore, dataRoot: string, picture: PictureRecord): Promise<boolean> => {
  for (const name of [picture.thumbPath, picture.filePath]) {
    if (hasPictureFile(dataRoot, name)) continue;
    const got = await store.download(name);
    if (!got.found) return false;
    writePictureFile(dataRoot, name, got.bytes);
  }
  return true;
};

/** One pass's worth of moving files: this computer's new pictures up, other computers' pictures down. */
export async function syncPictureFiles(db: SqliteDatabase, store: PictureStore, dataRoot: string): Promise<PictureFileSync> {
  const result = { uploaded: 0, downloaded: 0, failed: [] as string[] };
  let downloads = 0;
  for (const picture of db.picturesToUpload()) {
    const local = hasPictureFile(dataRoot, picture.filePath) && hasPictureFile(dataRoot, picture.thumbPath);
    try {
      if (local) {
        await upload(store, dataRoot, picture);
        db.markPictureUploaded(picture.id);
        result.uploaded += 1;
      } else if (downloads < DOWNLOADS_PER_PASS) {
        downloads += 1;
        if (await download(store, dataRoot, picture)) {
          db.markPictureUploaded(picture.id);
          result.downloaded += 1;
        }
      }
    } catch (error) {
      result.failed.push(`${picture.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return result;
}
