// THE PICTURES PAGE (owner, 29 Nov 2026: upload a picture, name it, search it, filter it by With rate, Without rate or
// Posters, click it to see it large).
//
//   listPictures     anyone given Pictures (PERMISSION.PICTURES), on any computer. Reads only.
//   getPictureImage  one picture's thumbnail or full file as a data URL, or null while it is still on its way here.
//   addPicture       the same permission, where the PICTURES lease is held (its own since 21 Dec 2026, cloud 066,
//                    leaseChannels.ts). The file and its thumbnail are checked, kept in the data folder, and the record
//                    written; the files go up to the cloud's picture store at the next sync pass (pictureFiles.ts).
//   renamePicture,   the same permission and lease. A removed picture is marked, never deleted.
//   removePicture
//   setPictureArticle  the same permission and lease: which article a picture shows, or none (local 129).
//   setPictureThumbnail  the same permission and lease: the article's thumbnail, shown on its card only (local 130).
//   listPictureArticles  the ERP's articles, offered when a picture's article is chosen. Reads only.
//
// Who did it is read here, never from the screen.

import crypto from "node:crypto";
import type { IpcMainInvokeEvent } from "electron";
import { PERMISSION, PICTURE_MAX_BYTES, asRecord, asString, isPictureKind, isPictureType, picturePaths } from "@erp/domain";
import { PictureRefused } from "@erp/data";
import { ipcMain } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import { DATA_KIND, type DataKind } from "../../shared/dataChange";
import { rejection, type SessionUser } from "../authorize";
import { refusalReason } from "../writeRefusal";
import { readPictureDataUrl, writePictureFile } from "../pictureFiles";
import type { IpcContext } from "./context";

/** What an operator is told. One place, for translation later (R21). */
export const PICTURE_MESSAGES = {
  BUSY: "The picture was not saved because another write is in progress. Nothing was changed. Please try again.",
  NOT_SAVED: "The picture could not be saved. Nothing was changed.",
  NOT_LOADED: "The pictures could not be loaded. Try again.",
  NOT_ALLOWED: "Your account does not have access to Pictures.",
  NOT_A_PICTURE: "That file could not be read as a picture. Choose a JPG, PNG or WEBP.",
} as const;

export interface PictureContext {
  db: IpcContext["db"];
  logger: Pick<IpcContext["logger"], "log">;
  authorizer: Pick<IpcContext["authorizer"], "requirePermission">;
  deviceId: string;
  /** This computer's data folder, where the pictures' files are kept. */
  dataRoot: string;
  announce?: (kinds: readonly DataKind[]) => void;
}

type Allowed = { ok: true; user: SessionUser } | { ok: false; reason: string };

/** The bytes of a base64 data URL of the given type, or null when it is not one. */
const bytesOf = (dataUrl: string, mimeType: string): Buffer | null => {
  const prefix = `data:${mimeType};base64,`;
  if (!dataUrl.startsWith(prefix)) return null;
  const bytes = Buffer.from(dataUrl.slice(prefix.length), "base64");
  return bytes.length > 0 ? bytes : null;
};

const whole = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value > 0 && value < 100_000 ? value : null);

export function registerPictureHandlers(ctx: PictureContext): void {
  const { db, logger, authorizer, deviceId, dataRoot } = ctx;
  const announce = ctx.announce ?? (() => undefined);

  const allowed = (event: IpcMainInvokeEvent): Allowed => {
    try {
      return { ok: true, user: authorizer.requirePermission(event, PERMISSION.PICTURES) };
    } catch (error) {
      return { ok: false, reason: rejection(error, PICTURE_MESSAGES.NOT_ALLOWED).reason };
    }
  };

  /** A write: allowed, done, logged, announced, or refused in words. */
  const write = <T>(event: IpcMainInvokeEvent, operation: string, work: (user: SessionUser) => T) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false as const, reason: who.reason };
    try {
      const value = work(who.user);
      logger.log({ module: "pictures", severity: "INFO", operation, deviceId, userId: who.user.id, message: operation });
      announce([DATA_KIND.PICTURES]);
      return { accepted: true as const, value };
    } catch (error) {
      const reason = error instanceof PictureRefused ? error.message : refusalReason(error, PICTURE_MESSAGES.BUSY, PICTURE_MESSAGES.NOT_SAVED);
      logger.log({ module: "pictures", severity: "WARNING", operation: `${operation}-refused`, deviceId, userId: who.user.id, message: reason });
      return { accepted: false as const, reason };
    }
  };

  ipcMain.handle(IPC.listPictures, (event, query?: unknown) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const fields = asRecord(query);
    try {
      return { accepted: true, value: db.listPictures({ search: asString(fields.search), kind: isPictureKind(fields.kind) ? fields.kind : null }) };
    } catch {
      return { accepted: false, reason: PICTURE_MESSAGES.NOT_LOADED };
    }
  });

  ipcMain.handle(IPC.getPictureImage, (event, id?: unknown, size?: unknown) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const picture = db.getPicture(asString(id));
    if (!picture) return { accepted: true, value: null };
    const full = size === "full";
    return { accepted: true, value: readPictureDataUrl(dataRoot, full ? picture.filePath : picture.thumbPath, full ? picture.mimeType : "image/jpeg") };
  });

  ipcMain.handle(IPC.addPicture, (event, input?: unknown) =>
    write(event, "add-picture", (user) => {
      const fields = asRecord(input);
      const mimeType = asString(fields.mimeType);
      if (!isPictureType(mimeType)) throw new PictureRefused(PICTURE_MESSAGES.NOT_A_PICTURE);
      const file = bytesOf(asString(fields.dataUrl), mimeType);
      const thumb = bytesOf(asString(fields.thumbDataUrl), "image/jpeg");
      if (!file || !thumb) throw new PictureRefused(PICTURE_MESSAGES.NOT_A_PICTURE);
      if (file.length > PICTURE_MAX_BYTES) throw new PictureRefused("That picture is larger than 15 MB. Choose a smaller one.");
      const id = crypto.randomUUID();
      const kind = isPictureKind(fields.kind) ? fields.kind : asString(fields.kind);
      const paths = picturePaths(id, mimeType);
      // The files first: a record is never written for a picture that is not on this computer.
      writePictureFile(dataRoot, paths.file, file);
      writePictureFile(dataRoot, paths.thumb, thumb);
      return db.addPicture({
        id, name: asString(fields.name), kind: kind as never, article: asString(fields.article), isThumbnail: fields.isThumbnail === true, mimeType, sizeBytes: file.length,
        width: whole(fields.width), height: whole(fields.height), sha256: crypto.createHash("sha256").update(file).digest("hex"),
      }, user.username);
    }));

  ipcMain.handle(IPC.renamePicture, (event, id?: unknown, name?: unknown) =>
    write(event, "rename-picture", () => db.renamePicture(asString(id), asString(name))));

  ipcMain.handle(IPC.setPictureArticle, (event, id?: unknown, article?: unknown) =>
    write(event, "set-picture-article", () => db.setPictureArticle(asString(id), asString(article))));

  ipcMain.handle(IPC.setPictureThumbnail, (event, id?: unknown, isThumbnail?: unknown) =>
    write(event, "set-picture-thumbnail", () => db.setPictureThumbnail(asString(id), isThumbnail === true)));

  // The article a picture shows, as Product Master knows it: its group and colours (the viewer's panel). Reads only.
  ipcMain.handle(IPC.getPictureArticleInfo, (event, article?: unknown) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      return { accepted: true, value: db.getPictureArticleInfo(asString(article)) };
    } catch {
      return { accepted: false, reason: PICTURE_MESSAGES.NOT_LOADED };
    }
  });

  ipcMain.handle(IPC.listPictureArticles, (event) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      return { accepted: true, value: db.listPictureArticles() };
    } catch {
      return { accepted: false, reason: PICTURE_MESSAGES.NOT_LOADED };
    }
  });

  ipcMain.handle(IPC.removePicture, (event, id?: unknown) =>
    write(event, "remove-picture", (user) => db.removePicture(asString(id), user.username)));
}
