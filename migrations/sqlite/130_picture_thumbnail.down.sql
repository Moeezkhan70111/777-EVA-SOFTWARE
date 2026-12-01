-- Undo 130: pictures forget which one is their article's thumbnail.

DROP INDEX IF EXISTS idx_pictures_thumbnail;

ALTER TABLE pictures DROP COLUMN is_thumbnail;
