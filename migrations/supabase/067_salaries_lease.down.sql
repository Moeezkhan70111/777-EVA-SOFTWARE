-- Undoes 067: employees go back under ACCOUNTS, and the SALARIES lease is removed.
--
-- Refused while anything names SALARIES: domain_lease_events once it has been granted (a grant is history and is never
-- deleted), so after a grant this is not reversible by rows alone, by design. Before a grant it removes cleanly.
-- Employee records and the log are not touched. After it, employee revisions are accepted again only from ACCOUNTS'
-- holder, so a computer that wrote employees under SALARIES must stop before this runs.

begin;

update public.leased_record_types
   set lease_domain = 'ACCOUNTS'
 where aggregate_type in ('EMPLOYEE');

update public.sync_aggregate_types
   set note = 'One employee and their monthly salary (044, Salaries page): a leased record, accounts lease. Moves no stock or money.'
 where aggregate_type in ('EMPLOYEE');

delete from public.domain_leases where domain = 'SALARIES';
delete from public.lease_domains where domain = 'SALARIES';

commit;
