// THE PICTURES PAGE (owner, 29 Nov 2026), local 128. A picture's record: its name, kind and file facts, written on the
// computer holding the PICTURES lease (MASTER_DATA until cloud 066) and travelling as the PICTURE leased record. The files are not here:
// the desktop keeps them in the data folder and moves them through the cloud's picture store (pictureFiles.ts). This
// module says which pictures this computer still has to upload, and keeps that note (picture_uploads, never travels).
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import { cleanPictureArticle, cleanPictureName, pictureArticleProblem, picturePaths, pictureProblem, type PictureKind, type PictureMimeType } from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";

type Row = Record<string, unknown>;

/** Refused in words: the upload dialog shows the reason as it is. */
export class PictureRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PictureRefused";
  }
}

export interface PictureRecord {
  readonly id: string;
  readonly name: string;
  readonly kind: PictureKind;
  /** The article the picture shows, or null (local 129). */
  readonly article: string | null;
  /** Its article's thumbnail: the cover of the article's card and shown nowhere else (local 130). */
  readonly isThumbnail: boolean;
  readonly mimeType: PictureMimeType;
  readonly sizeBytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly sha256: string;
  readonly filePath: string;
  readonly thumbPath: string;
  readonly createdBy: string | null;
  readonly createdAt: string;
}

/** What Product Master says about the article a picture shows: its group, its colours and each size's selling price. */
export interface PictureArticleInfo {
  groupName: string | null;
  colours: string[];
  prices: { size: string; sellingPricePaisa: number }[];
}

export interface NewPicture {
  readonly id: string;
  readonly name: string;
  readonly kind: PictureKind;
  readonly article?: string | null;
  /** Make it its article's thumbnail; the article's old thumbnail becomes an ordinary picture again. */
  readonly isThumbnail?: boolean;
  readonly mimeType: PictureMimeType;
  readonly sizeBytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly sha256: string;
}

const COLUMNS = "id, name, kind, article, is_thumbnail, mime_type, size_bytes, width, height, sha256, file_path, thumb_path, created_by, created_at";

const NO_ARTICLE_THUMBNAIL = "A thumbnail is the cover of an article's card. Give the picture an article first.";

/** Inside the caller's transaction: the article's other thumbnails become ordinary pictures again (one per article). */
function clearOtherThumbnails(database: SqliteDatabase, article: string, keepId: string, now: string): void {
  database.db
    .prepare("UPDATE pictures SET is_thumbnail = 0, updated_at = ? WHERE article = ? AND is_thumbnail = 1 AND id <> ? AND deleted_at IS NULL")
    .run(now, article, keepId);
}

/** Runs a write as one transaction, so a new thumbnail and the old one's change are never seen apart. */
function inTransaction<T>(database: SqliteDatabase, write: () => T): T {
  database.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const result = write();
    database.db.exec("COMMIT");
    return result;
  } catch (error) {
    try { database.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
    throw error;
  }
}

const toRecord = (row: Row): PictureRecord => ({
  id: String(row.id), name: String(row.name), kind: String(row.kind) as PictureKind, article: row.article == null ? null : String(row.article), isThumbnail: Number(row.is_thumbnail) === 1, mimeType: String(row.mime_type) as PictureMimeType,
  sizeBytes: Number(row.size_bytes), width: row.width == null ? null : Number(row.width), height: row.height == null ? null : Number(row.height),
  sha256: String(row.sha256), filePath: String(row.file_path), thumbPath: String(row.thumb_path),
  createdBy: row.created_by == null ? null : String(row.created_by), createdAt: String(row.created_at),
});

export const pictureMethods = {
  /** Adds a picture's record. Its files are already in the data folder: the caller wrote them first. */
  addPicture(this: SqliteDatabase, input: NewPicture, actor: string | null): PictureRecord {
    const problem = pictureProblem(input) ?? pictureArticleProblem(input.article);
    if (problem) throw new PictureRefused(problem);
    if (!/^[0-9a-f-]{36}$/.test(input.id)) throw new PictureRefused("This picture could not be identified. Nothing was saved.");
    if (!/^[0-9a-f]{64}$/.test(input.sha256)) throw new PictureRefused("This picture could not be read. Nothing was saved.");
    const article = cleanPictureArticle(input.article);
    if (input.isThumbnail && !article) throw new PictureRefused(NO_ARTICLE_THUMBNAIL);
    const paths = picturePaths(input.id, input.mimeType);
    const now = new Date().toISOString();
    inTransaction(this, () => {
      this.db
        .prepare(
          `INSERT INTO pictures (id, name, kind, article, is_thumbnail, mime_type, size_bytes, width, height, sha256, file_path, thumb_path, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(input.id, cleanPictureName(input.name), input.kind, article, input.isThumbnail ? 1 : 0, input.mimeType, input.sizeBytes, input.width, input.height, input.sha256, paths.file, paths.thumb, actor, now, now);
      if (input.isThumbnail && article) clearOtherThumbnails(this, article, input.id, now);
    });
    return this.getPicture(input.id) as PictureRecord;
  },

  getPicture(this: SqliteDatabase, id: string): PictureRecord | null {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM pictures WHERE id = ? AND deleted_at IS NULL`).get(id) as Row | undefined;
    return row ? toRecord(row) : null;
  },

  /** Every picture, newest first: all, or one kind, and by name when searched. */
  listPictures(this: SqliteDatabase, query: { search?: string; kind?: PictureKind | null } = {}): PictureRecord[] {
    const where = ["deleted_at IS NULL"];
    const values: string[] = [];
    if (query.kind) { where.push("kind = ?"); values.push(query.kind); }
    const search = cleanPictureName(query.search ?? "");
    // By name or by article (owner, 29 Nov 2026: an article's pictures are found by its name too).
    if (search) { where.push("(name LIKE ? COLLATE NOCASE OR article LIKE ? COLLATE NOCASE)"); values.push(`%${search}%`, `%${search}%`); }
    const rows = this.db.prepare(`SELECT ${COLUMNS} FROM pictures WHERE ${where.join(" AND ")} ORDER BY created_at DESC, name`).all(...values) as Row[];
    return rows.map(toRecord);
  },

  renamePicture(this: SqliteDatabase, id: string, name: string): PictureRecord {
    const current = this.getPicture(id);
    if (!current) throw new PictureRefused("That picture is no longer here.");
    const problem = pictureProblem({ ...current, name });
    if (problem) throw new PictureRefused(problem);
    this.db.prepare("UPDATE pictures SET name = ?, updated_at = ? WHERE id = ?").run(cleanPictureName(name), new Date().toISOString(), id);
    return this.getPicture(id) as PictureRecord;
  },

  /**
   * Says which article a picture shows, or none (local 129). A thumbnail moved to another article becomes that article's
   * thumbnail (the old one there an ordinary picture again); a thumbnail given no article stops being one.
   */
  setPictureArticle(this: SqliteDatabase, id: string, article: string | null): PictureRecord {
    const current = this.getPicture(id);
    if (!current) throw new PictureRefused("That picture is no longer here.");
    const problem = pictureArticleProblem(article);
    if (problem) throw new PictureRefused(problem);
    const cleaned = cleanPictureArticle(article);
    const now = new Date().toISOString();
    inTransaction(this, () => {
      this.db.prepare("UPDATE pictures SET article = ?, is_thumbnail = ?, updated_at = ? WHERE id = ?").run(cleaned, current.isThumbnail && cleaned ? 1 : 0, now, id);
      if (current.isThumbnail && cleaned) clearOtherThumbnails(this, cleaned, id, now);
    });
    return this.getPicture(id) as PictureRecord;
  },

  /**
   * Makes a picture its article's thumbnail, or an ordinary picture again (owner, 2 Dec 2026). One thumbnail per
   * article: the old one becomes an ordinary picture, with its kind as it was.
   */
  setPictureThumbnail(this: SqliteDatabase, id: string, isThumbnail: boolean): PictureRecord {
    const current = this.getPicture(id);
    if (!current) throw new PictureRefused("That picture is no longer here.");
    if (isThumbnail && !current.article) throw new PictureRefused(NO_ARTICLE_THUMBNAIL);
    const now = new Date().toISOString();
    inTransaction(this, () => {
      this.db.prepare("UPDATE pictures SET is_thumbnail = ?, updated_at = ? WHERE id = ?").run(isThumbnail ? 1 : 0, now, id);
      if (isThumbnail && current.article) clearOtherThumbnails(this, current.article, id, now);
    });
    return this.getPicture(id) as PictureRecord;
  },

  /**
   * What Product Master says about an article a picture shows (owner's viewer design, 2 Dec 2026): its group ("EVR
   * GENTS") and every colour it is made in. An article Product Master does not have gets no group and no colours.
   */
  getPictureArticleInfo(this: SqliteDatabase, article: string): PictureArticleInfo {
    const name = String(article ?? "").trim();
    if (!name) return { groupName: null, colours: [], prices: [] };
    const group = this.db
      .prepare(
        `SELECT g.group_name AS name, COUNT(1) AS n FROM article_sizes s JOIN product_groups g ON g.id = s.product_group_id
          WHERE s.article = ? COLLATE NOCASE AND s.status = 'ACTIVE' AND s.deleted_at IS NULL GROUP BY g.group_name ORDER BY n DESC LIMIT 1`
      )
      .get(name) as Row | undefined;
    const colours = this.db
      .prepare(
        `SELECT DISTINCT v.color AS color FROM product_variants v JOIN article_sizes s ON s.id = v.article_size_id
          WHERE s.article = ? COLLATE NOCASE AND s.status = 'ACTIVE' AND s.deleted_at IS NULL
            AND v.deleted_at IS NULL AND COALESCE(v.status, 'ACTIVE') = 'ACTIVE' ORDER BY v.color`
      )
      .all(name) as Row[];
    // Each size's selling price as the Product List shows it (owner, 14 Dec 2026: a Colors picture gets a priced copy).
    const prices = this.db
      .prepare(
        `SELECT size, selling_price_paisa AS price FROM article_sizes
          WHERE article = ? COLLATE NOCASE AND status = 'ACTIVE' AND deleted_at IS NULL AND selling_price_paisa IS NOT NULL ORDER BY size`
      )
      .all(name) as Row[];
    return {
      groupName: group?.name == null ? null : String(group.name),
      colours: colours.map((row) => String(row.color)),
      prices: prices.map((row) => ({ size: String(row.size ?? ""), sellingPricePaisa: Number(row.price) })),
    };
  },

  /** The articles a picture can be of: every live article in Product Master, A to Z. */
  listPictureArticles(this: SqliteDatabase): string[] {
    const rows = this.db.prepare("SELECT DISTINCT article FROM article_sizes WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY article").all() as Row[];
    return rows.map((row) => String(row.article));
  },

  /** Takes a picture off the page everywhere. The record is marked, never deleted, and its files stay. */
  removePicture(this: SqliteDatabase, id: string, actor: string | null): void {
    if (!this.getPicture(id)) throw new PictureRefused("That picture is no longer here.");
    const now = new Date().toISOString();
    this.db.prepare("UPDATE pictures SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?").run(now, actor, now, id);
  },

  /** Pictures whose files this computer has not yet put in the cloud's store. */
  picturesToUpload(this: SqliteDatabase): PictureRecord[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM pictures p WHERE p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM picture_uploads u WHERE u.picture_id = p.id) ORDER BY created_at`)
      .all() as Row[];
    return rows.map(toRecord);
  },

  markPictureUploaded(this: SqliteDatabase, id: string): void {
    this.db.prepare("INSERT OR IGNORE INTO picture_uploads (picture_id, uploaded_at) VALUES (?, ?)").run(id, new Date().toISOString());
  },
};

export type PictureMethods = typeof pictureMethods;
