-- CASH VOUCHERS SENT AGAIN, ONCE (owner, 2 Dec 2026: "pc-1 has made cash vouchers but pc 3 does not show corrected
-- balance in customer balance report. the correct balance of lateef gull hassan ... is 12276000 but pc3 shows 14 something").
--
-- From 127 (v0.6.18) a cash voucher's record carries a part for claim lines (cash_voucher_claim_items), empty on an
-- ordinary voucher. A computer still on v0.6.17 read that as a table it does not have and refused the whole voucher for
-- good, and it never reads a revision twice. PC3 was one: vouchers 200006 and 200007 (1 Dec) never reached it, so every
-- customer on them shows too much owed there. (From this release a part a computer does not have is left out when empty
-- and waits for an update when it is not -- masterRecords.ts -- so this cannot happen again.)
--
-- This queues every cash voucher the cloud already has, once more, on the computer that holds ACCOUNTS (PC1) and on no
-- other. Each goes as a new revision, and a computer on v0.6.18 or later writes it. A computer that already holds it
-- writes the same rows again. A voucher the cloud never had (test data from before going live) is not sent.
--
-- No table changes. The capture triggers are dropped while migrations run, so the marks are written here, as 122 does.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

INSERT INTO sync_dirty_records (aggregate_type, record_id, lease_epoch, marked_at)
SELECT 'CASH_VOUCHER', cv.id, l.epoch, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM cash_vouchers cv
JOIN sync_record_revisions r ON r.aggregate_type = 'CASH_VOUCHER' AND r.record_id = cv.id
JOIN sync_domain_leases l ON l.domain = 'ACCOUNTS' AND l.epoch > 0
 AND l.holder_device_id = (SELECT setting_value FROM app_settings WHERE setting_key = 'device.id')
WHERE 1
ON CONFLICT (aggregate_type, record_id) DO UPDATE SET lease_epoch = excluded.lease_epoch, marked_at = excluded.marked_at;
