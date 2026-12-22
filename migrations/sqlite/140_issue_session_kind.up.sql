-- RETURN MOVE OUT (owner, 22 Dec 2026: the store sends packets back to their supplier, and only the movement is
-- recorded, nothing in a ledger).
--
-- A Move Out session is now one of two kinds: ISSUE, a run to contractors (every session before this), or
-- SUPPLIER_RETURN, packets going back to their supplier. Each kind keeps its own open session on a computer, as Move
-- In and Return Move In do, so the two scanners on the Store page never share one. The session row had no party, so
-- the kind is kept here rather than read from its first scan.
--
-- Sessions stay on the store computer (they do not travel), so there is no cloud migration.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE raw_material_issue_sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'ISSUE' CHECK (kind IN ('ISSUE', 'SUPPLIER_RETURN'));
