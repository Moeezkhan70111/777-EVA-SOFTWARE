-- Salaries get their own write lease, SALARIES (owner, 22 Dec 2026: "make salaries page separate permission lease and
-- PC1 as writer of this page").
--
-- Since 044 an employee (with their salary history, carried inside the record) is a leased record under ACCOUNTS, with
-- cash vouchers, bills and the ledgers. ACCOUNTS is on PC4 (docs: pc4-temporary-writer). Employees now travel under a
-- lease of their own, as pictures did in 066, so who writes salaries is a decision of its own.
--
--   EMPLOYEE                                                    ACCOUNTS -> SALARIES
--   cash vouchers, bills, ledgers, claims, supplier bills       ACCOUNTS, unchanged
--
-- WHAT THIS DOES:
--   1. lease_domains gains SALARIES.
--   2. domain_leases gains its row, HELD BY NOBODY. Nothing is granted here: until the owner grants SALARIES to the
--      computer of their choice, no computer may add an employee or change a salary, and every computer still reads them.
--      Grant it straight after this runs, in the same sitting.
--   3. Its barrier starts at the last EMPLOYEE revision already in the log, so the computer granted SALARIES refuses its
--      own employee writes until it has pulled every employee written under ACCOUNTS (011's catch-up rule).
--   4. leased_record_types moves EMPLOYEE to SALARIES. push_leased_record reads it on every push, so its rules, lease
--      check, log trigger and doorbell are unchanged. Stored employees keep their rows and their history.
--
-- No employee row or log row is touched. ACCOUNTS' holder, epoch and barrier are not touched.
--
-- APPLY ONLY AFTER every computer runs the release that knows SALARIES, and after ACCOUNTS' holder has sent every
-- employee change it holds. An employee revision still stamped ACCOUNTS is refused NOT_LEASE_HOLDER after this,
-- visibly, in that computer's dead letters. Reading is unaffected: a release that does not know SALARIES skips it in
-- current_leases() and still shows every employee.
--
-- Requires 011, 013 and 044. Contains no revoke, so it runs through execute_sql as well as the SQL editor. TEST project
-- first. Safe to run twice: a second run changes nothing (the barrier is only set when the row is first made).
-- PREPARED, NOT APPLIED to either project.

begin;

insert into public.lease_domains (domain, note) values
  ('SALARIES', 'The Salaries page (067): employees added and salaries changed on a computer of their own, apart from the accounts (ACCOUNTS).')
on conflict (domain) do nothing;

insert into public.domain_leases (domain, barrier_seq)
select 'SALARIES', coalesce(max(l.seq), 0)
  from public.sync_event_log l
 where l.aggregate_type = 'EMPLOYEE'
on conflict (domain) do nothing;

update public.leased_record_types
   set lease_domain = 'SALARIES'
 where aggregate_type in ('EMPLOYEE');

update public.sync_aggregate_types
   set note = 'One employee and their monthly salary (044, Salaries page): a leased record, its own SALARIES lease since 067. Moves no stock or money.'
 where aggregate_type in ('EMPLOYEE');

commit;
