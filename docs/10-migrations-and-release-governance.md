# Migration and Release Governance

## Migration Policy
- Never alter production schema manually.
- All schema changes must be migration files committed to source control.
- Every migration must include:
  - forward script
  - rollback script (or explicit non-reversible rationale)
  - data backfill strategy if required

## Naming Convention
- 001_initial_schema
- 002_add_projection_tables
- 003_add_operator_and_device
- 004_add_reporting_summary
- 005_add_audit_and_health

## Deployment Order
1. Check that the local SQLite migration chain is whole. `scripts/release.mjs` does this from the
   actual files (`scripts/migrationChain.mjs`) before any release side effect. It stops and names
   the missing or invalid migration (docs/14, Release workflow).
   - Every migration number must be present from 001 to the highest, without gaps or duplicates.
     Each needs its `.up.sql` and `.down.sql`; only the historical 005–014 lack a rollback.
   - A build must contain every migration already applied to any target PC database.
   - Migration 134 must only ship with migration 133.
   - Once any PC has applied 134, every subsequent build must continue shipping 134.
   - The application refuses to open a database containing a migration newer than the
     migrations shipped by that build.
2. Run local SQLite migration chain.
3. Run Supabase migration chain.
4. Run migration verification tests.
5. Enable feature flags that depend on new schema.

## Compatibility Rules
- New code must be backward compatible with previous schema for one release window.
- Breaking schema changes require dual-write or dual-read transition plan.

## Change Control
- Architectural change request required for cross-context schema impact.
- Update ER diagrams and event catalog in same pull request.
