-- MANUAL PRODUCTION AFTER THE ORDER IS RESTORED (owner, 7 Dec 2026: "if after entering new production pc2 is on 0.26 and
-- after that it updates on 0.27, the previous productions will be removed or not?").
--
-- The first form of 135 (v0.6.27) voided every manual production entry a computer held when it updated, not only those
-- made before the owner's order. PC1 updated first and went on entering production, and those new entries reached PC2
-- and PC3 while they were still on v0.6.26. When either then updated to v0.6.27, 135 voided them there, on that computer
-- alone: PC1 and the cloud still hold them live.
--
-- This restores exactly those: voided by 135 (its reason, word for word) yet made at or after v0.6.27 was published
-- (2026-12-07T07:55:49Z). An entry somebody voided by hand has its own reason and is left alone. Nothing is sent: each
-- is already live in the cloud, as PC1 made it. Carton stock is not touched, as 135 did not touch it.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

UPDATE manual_production_entries
   SET voided_at = NULL,
       voided_by = NULL,
       void_reason = NULL
 WHERE voided_at IS NOT NULL
   AND entry_ts >= '2026-12-07T07:55:49.000Z'
   AND void_reason = 'Removed on the owner''s instruction, 7 Dec 2026: manual production is not paid in the Contractor Ledger. Carton stock left as it was.';
