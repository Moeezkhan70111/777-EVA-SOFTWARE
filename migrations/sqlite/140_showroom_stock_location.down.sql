-- Undo 140: the location projection no longer allows SHOWROOM or TRANSIT. It fails, changing nothing, while
-- any such row exists, so no showroom stock is ever dropped. (No semicolons in comments.)

CREATE TABLE stock_projection_by_location_without_showroom (
  product_variant_id TEXT NOT NULL,
  location_type TEXT NOT NULL,
  location_id TEXT NOT NULL,
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (product_variant_id, location_type, location_id),
  FOREIGN KEY (product_variant_id) REFERENCES product_variants(id),
  CHECK (location_type IN ('FACTORY','WAREHOUSE','GATE','VEHICLE','CUSTOMER','UNKNOWN'))
);

INSERT INTO stock_projection_by_location_without_showroom (product_variant_id, location_type, location_id, quantity_on_hand, updated_at)
SELECT product_variant_id, location_type, location_id, quantity_on_hand, updated_at FROM stock_projection_by_location
ORDER BY rowid;

DROP TABLE stock_projection_by_location;

ALTER TABLE stock_projection_by_location_without_showroom RENAME TO stock_projection_by_location;
