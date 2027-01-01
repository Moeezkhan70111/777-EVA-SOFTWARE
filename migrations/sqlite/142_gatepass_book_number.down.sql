-- Undo local 142: gatepasses and their versions no longer keep a book number. Everything else is untouched.

ALTER TABLE gatepass_versions DROP COLUMN book_number;
ALTER TABLE gatepasses DROP COLUMN book_number;
