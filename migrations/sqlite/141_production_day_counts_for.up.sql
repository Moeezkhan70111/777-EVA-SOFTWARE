-- A COMPLETED DAY CAN COUNT AS TODAY'S PRODUCTION (owner, 26 Dec 2026: "our today's production does not always rely on
-- date"). On the 26th the latest production may be saved and completed for the 25th. Ticking "Count as today's
-- production" when completing it writes the business day it was completed on here, and Carton Stock's Production
-- added card goes green for that day too. Nothing else reads it: Daily Production and the entries go by their own day.
--
-- counts_for_date  the Asia/Karachi day the completed day stands in for (YYYY-MM-DD), or NULL: the day counts only as
--                  itself, as every row did before this.
--
-- It travels inside the PRODUCTION_DAY record that already exists (whole row), so there is no cloud migration. A
-- computer without this column drops it on arrival (version-tolerant sync, local 132) and is otherwise unchanged.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE production_days ADD COLUMN counts_for_date TEXT CHECK (counts_for_date IS NULL OR length(counts_for_date) = 10);
