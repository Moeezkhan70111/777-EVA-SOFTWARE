-- Undo 129: pictures forget their article.

DROP INDEX IF EXISTS idx_pictures_article;

ALTER TABLE pictures DROP COLUMN article;
