-- 144: LOCAL group parties are allowed at the showroom by default (owner, 21 Dec 2026).
--
-- "If the group is LOCAL its tick to show in showroom is enabled by default, but we can switch it off if needed."
-- So the tick has three states. showroom_set = 0: nobody chose, and the party is allowed when it is in the LOCAL group
-- (or was ticked before this). showroom_set = 1: someone chose on its form, and showroom_allowed is that choice, an
-- off included. The rule is worked out in one place (showroomAllowedSql in parties.ts). The column travels with the
-- party record, whole row, like showroom_allowed.
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE parties ADD COLUMN showroom_set INTEGER NOT NULL DEFAULT 0 CHECK (showroom_set IN (0, 1));
