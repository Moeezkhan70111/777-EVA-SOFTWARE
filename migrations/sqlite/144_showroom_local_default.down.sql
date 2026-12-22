-- Undo 144. A party switched off at the showroom by choice falls back to its tick alone.
-- (No semicolons in comments.)

ALTER TABLE parties DROP COLUMN showroom_set;
