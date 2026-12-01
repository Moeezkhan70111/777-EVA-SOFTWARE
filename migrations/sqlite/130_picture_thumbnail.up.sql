-- AN ARTICLE'S THUMBNAIL (owner, 2 Dec 2026: "make a way so that i can set an image as a thumbnail and it does not show
-- in image sliders or anywhere else").
--
--   pictures.is_thumbnail   1 when the picture is its article's thumbnail: the cover of the article's card on the
--                           Pictures page and nothing else (not in the viewer, the counts or the filters). At most one
--                           live thumbnail per article, kept by the code that sets it (pictures.ts), not by an index, so
--                           a computer that receives the new thumbnail before the old one's change is never refused.
--                           A column of the PICTURE record, so it travels with it like article (129).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE pictures ADD COLUMN is_thumbnail INTEGER NOT NULL DEFAULT 0 CHECK (is_thumbnail IN (0, 1));

CREATE INDEX IF NOT EXISTS idx_pictures_thumbnail ON pictures(article, is_thumbnail);
