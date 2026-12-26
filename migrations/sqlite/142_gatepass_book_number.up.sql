-- THE GATEPASS'S BOOK NUMBER (owner, 26 Dec 2026: on the Gatepass party row, "Book number, current balance and limit"
-- in place of Bilty No., Via and Remarks). The clerk types the bill-book number when making the gatepass. It is kept
-- with the gatepass, printed on it, and written as the Bill book no. of the bill the gatepass makes.
--
-- book_number  the bill-book number as typed, or NULL. Every gatepass before this has none.
--
-- A gatepass's earlier versions (local 118) keep it too, so an edit that changes it is on record.
-- It travels inside the GATEPASS record that already exists (whole rows), so there is no cloud migration. A computer
-- without these columns drops them on arrival (version-tolerant sync, local 132).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE gatepasses ADD COLUMN book_number TEXT;
ALTER TABLE gatepass_versions ADD COLUMN book_number TEXT;
