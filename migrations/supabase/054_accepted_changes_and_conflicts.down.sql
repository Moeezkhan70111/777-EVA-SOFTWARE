-- 054 down: no accepted-change or conflict tables, and no lease mode, as 053 and 011 left them.
--
-- REFUSES, changing nothing, when undoing would lose history or change who writes:
--   * accepted_changes, record_conflicts or record_conflict_resolutions holds any row (they are append-only records of
--     what the cloud accepted and refused, and Stage 3b's push_record depends on them), or
--   * any domain is not LEASE (a PERSON domain would silently go back to its lease holder).
-- On TEST after 054 alone, all three are empty and every domain is LEASE, so this runs.

begin;

do $$
begin
  if exists (select 1 from public.accepted_changes) or exists (select 1 from public.record_conflicts)
     or exists (select 1 from public.record_conflict_resolutions) then
    raise exception 'STOP: 054 down would delete accepted changes or conflicts. Nothing was changed.';
  end if;
  if exists (select 1 from public.domain_leases where mode <> 'LEASE') then
    raise exception 'STOP: a domain is not LEASE. Put it back to LEASE first. Nothing was changed.';
  end if;
end;
$$;

drop function if exists public.record_conflict_once(text, text, text, text, bigint, bigint, jsonb, jsonb, text, text, bigint, text);
drop function if exists public.accept_change_once(text, text, text, bigint, text, text, bigint, jsonb);

drop table if exists public.record_conflict_resolutions;
drop table if exists public.record_conflicts;
drop table if exists public.accepted_changes;

drop function if exists public.refuse_write_path_history_change();

alter table public.domain_leases drop constraint if exists domain_leases_mode_check;
alter table public.domain_leases drop column if exists mode;

commit;
