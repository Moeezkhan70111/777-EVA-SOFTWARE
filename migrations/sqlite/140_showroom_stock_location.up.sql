-- 140: the showroom's cartons, and cartons on their way there, get their own places in the location projection
-- (docs/65 phases 2 and 3).
--
-- stock_projection_by_location keeps the cartons of each place. The factory's finished cartons are its
-- WAREHOUSE rows, and every factory figure (Current Stock, what a gatepass may take, the reconciliation)
-- reads those rows alone. The showroom's cartons will be rows of type SHOWROOM, and cartons sent and not yet
-- received rows of type TRANSIT, so neither can ever be counted as free for a factory gatepass. Carton Stock
-- shows Factory, Showroom and All from these rows.
--
-- The table's CHECK did not allow SHOWROOM or TRANSIT, so it is rebuilt with them added. Every row is copied as it is,
-- nothing else about the table changes, and nothing depends on it (no index, trigger or view names it),
-- as when 025 rebuilt it. No row of either type exists until a Stock Transfer makes one (local 141).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE stock_projection_by_location_with_showroom (
  product_variant_id TEXT NOT NULL,
  location_type TEXT NOT NULL,
  location_id TEXT NOT NULL,
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (product_variant_id, location_type, location_id),
  FOREIGN KEY (product_variant_id) REFERENCES product_variants(id),
  CHECK (location_type IN ('FACTORY','WAREHOUSE','GATE','VEHICLE','CUSTOMER','UNKNOWN','SHOWROOM','TRANSIT'))
);

INSERT INTO stock_projection_by_location_with_showroom (product_variant_id, location_type, location_id, quantity_on_hand, updated_at)
SELECT product_variant_id, location_type, location_id, quantity_on_hand, updated_at FROM stock_projection_by_location
ORDER BY rowid;

DROP TABLE stock_projection_by_location;

ALTER TABLE stock_projection_by_location_with_showroom RENAME TO stock_projection_by_location;
