-- THE ARTICLE A PICTURE SHOWS (owner, 29 Nov 2026: "one article has multiple pictures. make so that when opened, user
-- can also select and see the other images of same article").
--
--   pictures.article   the article the picture is of, upper-case, or NULL when it is of none (a general poster).
--                      Chosen from the ERP's articles or typed. A column of the PICTURE record, so it travels with it.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE pictures ADD COLUMN article TEXT;

CREATE INDEX IF NOT EXISTS idx_pictures_article ON pictures(article);
