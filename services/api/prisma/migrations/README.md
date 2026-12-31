# DisFAP control-plane database

PostgreSQL schema managed with Prisma. The canonical model is
[`schema.prisma`](../schema.prisma); the migration directories below are the
immutable, ordered change history used to bring a database to that model.
Apply reviewed migrations with `npx prisma migrate deploy`. Create a migration
for a schema change with `npx prisma migrate dev --name <description>` against a
disposable development database, then review the generated SQL before merging.

## History

| Migration | What it is |
|---|---|
| `20261016000000_init` | The initial baseline, generated from an **empty** datamodel (`prisma migrate diff --from-empty --to-schema-datamodel`). Creates every table, enum, index and FK in `schema.prisma`, including `sessions.license_id` and `sessions_license_id_state_idx`. |
| `20261016010000_external_identities` | Adds `external_identities` — the `(issuer, subject) → user_id` map for OIDC identities, with a `UNIQUE (issuer, subject)` index and an FK to `users`. Authored with `prisma migrate diff --from-url <baseline> --to-schema-datamodel`. |
| `20261111000000_session_disconnect_lifecycle` | Adds the persisted reconnect deadline, indexes for lifecycle reaper scans, and a unique usage-record-per-session constraint. It fails if historical usage contains duplicate session rows; resolve those explicitly before applying. |
| `20261112000000_license_access_duration` | Adds the nullable per-listing maximum rental duration. Existing listings remain governed by the API's global cap. |
| `20261115000000_rental_generation_binding` | Adds `software_licenses.current_rental_id` (the exact rental generation allowed to release the license) and backfills it for existing open rentals. The backfill also repairs the old unsafe-release residue: an open rental forces the license to `rented` with that rental's rentee, even if the status was incorrectly `available`/`paused`. Adds the partial unique index `license_rentals_one_open_per_license_key` (`WHERE ended_at IS NULL`) so PostgreSQL itself enforces at most one open rental per license. The migration aborts if existing data already has multiple open rentals for one license; reconcile those rows before applying. The partial index is intentionally not represented in `schema.prisma`. |
| `20261210000000_custom_ai_app_listings` | Adds listing kind, HTTPS app destination, and optional study/cohort ID as separate marketplace metadata. Existing listings default to `software`; database checks require custom AI listings to have an app URL and prevent URLs being attached to ordinary software rows. |
| `20261210010000_ai_provider_seats` | Adds a provider identifier for ChatGPT, Gemini, and Claude listings. Provider-seat listings point to the public provider sign-in page; the owner must assign each renter an individual provider seat outside DisFAP. No provider credentials or browser state are stored. |
| `20261210020000_native_ai_page` | Adds the owner-funded native AI page: `sessions.ai_token_hash` (unique SHA-256 of the page capability) with an expiry, `software_licenses.ai_model`, an `ai-native` listing kind (provider required, no app URL), and `ai_provider_keys` holding the RSA-OAEP-sealed owner key (one per owner/provider). No provider credential is ever returned to a renter. |

## Fresh database

A brand-new, empty database is the intended target:

```bash
cd services/api
DATABASE_URL=... npx prisma migrate deploy
```

The full history is validated against a throwaway local PostgreSQL cluster:
`migrate deploy` applies cleanly to a fresh database, and the env-gated
`test/prisma-persistence.pg.test.ts` / `test/marketplace-concurrency.pg.test.ts`
suites prove persistence, row-level CAS, the one-open-rental index, and
transactional rollback. The generation-binding migration was also applied by
Prisma to a pre-populated database (pointer backfilled), and separately to a
database with duplicate open rentals (aborted without creating the column).

## Baselining an existing database

If a database was already created out-of-band (e.g. with `prisma db push` or by
hand) **before** this migration history existed, do **not** run
`migrate deploy` against it — the baseline's `CREATE TABLE` statements would
collide. Instead, mark the baseline as already applied, *after* verifying the
live schema matches `schema.prisma`:

```bash
cd services/api
npx prisma migrate diff \
  --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel prisma/schema.prisma   # expect: no difference
npx prisma migrate resolve --applied 20261016000000_init
```

`migrate resolve --applied` only records the migration in `_prisma_migrations`;
it changes no data. Never run it against a database whose schema does not
actually match, and never point either command at a database you cannot afford
to lose.

## Safety

- Do not apply this migration to an existing, important, or production database.
- Do not reset or `db push --force` an existing database.
- Back up the target database and apply migrations through the deployment
  runbook during a reviewed release window.
- Treat migrations already applied to any shared database as immutable. Fix a
  mistake with a new forward migration; never delete or rewrite migration
  history to make the directory look cleaner.
- To validate locally, use a disposable cluster (see the commands in
  [implementation history](../../../../docs/project/implementation-history.md) §10.2), never the developer's working database.
