-- EVERY MANUAL PRODUCTION ENTRY VOIDED, ONCE (owner, 7 Dec 2026: "delete any manual production recorded in the software
-- ever. also remove them from contractors ledger." and "do not touch the carton stock. keep it as it is").
--
-- A delete cannot replicate (manualProductionVoid.ts), so every entry still live is VOIDED: kept, marked with when and
-- why. The Contractor Ledger reads only live entries, so nobody is owed for any of them any more, paid or not.
--
-- CARTON STOCK IS NOT TOUCHED. An ordinary void also writes a MANUAL_PRODUCTION_VOID movement taking the cartons out.
-- This one writes none, on the owner's word: the cartons went on into gatepasses and stock adjustments long ago, and
-- the store figure is right as it stands.
--
-- Every computer voids its own copy, so its ledger is right as soon as it installs. On the computer holding CARTON_STOCK
-- (PC1) every entry the cloud already has is queued once more as a new revision, so the cloud and any computer that
-- installs later read the void too. A test entry the cloud never had (from before going live) is voided here and not
-- sent. The capture triggers are dropped while migrations run, so the marks are written here, as 131 does.
--
-- ONLY ENTRIES MADE BEFORE THE ORDER (corrected in v0.6.28). The order was about manual production recorded up to then,
-- so only entries made before v0.6.27 was published (2026-12-07T07:55:49Z) are voided. Production entered on PC1 after
-- it installed v0.6.27 reached a computer still on v0.6.26, and the first form of 135 voided it there when that computer
-- updated, on that computer alone. 136 restores any it voided.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

INSERT INTO sync_dirty_records (aggregate_type, record_id, lease_epoch, marked_at)
SELECT 'MANUAL_PRODUCTION_ENTRY', e.id, l.epoch, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM manual_production_entries e
JOIN sync_record_revisions r ON r.aggregate_type = 'MANUAL_PRODUCTION_ENTRY' AND r.record_id = e.id
JOIN sync_domain_leases l ON l.domain = 'CARTON_STOCK' AND l.epoch > 0
 AND l.holder_device_id = (SELECT setting_value FROM app_settings WHERE setting_key = 'device.id')
WHERE e.voided_at IS NULL AND e.entry_ts < '2026-12-07T07:55:49.000Z'
ON CONFLICT (aggregate_type, record_id) DO UPDATE SET lease_epoch = excluded.lease_epoch, marked_at = excluded.marked_at;

UPDATE manual_production_entries
   SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       voided_by = NULL,
       void_reason = 'Removed on the owner''s instruction, 7 Dec 2026: manual production is not paid in the Contractor Ledger. Carton stock left as it was.'
 WHERE voided_at IS NULL AND entry_ts < '2026-12-07T07:55:49.000Z';
