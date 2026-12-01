# INKHUB Database & Data Strategy

## Stack (local)

- **PostgreSQL 15** (`postgres:15-alpine`, container `inkhub_postgres`), DB `inkhub_medusa`, port 5432.
- **MikroORM** via Medusa modules — migrations are per-module, tracked in `mikro_orm_migrations`.
- **Verified:** 189 migration rows recorded; all module migrations + link sync + search index creation succeed.

## What `db:migrate` created (verified 2026-12-01)

Modules: `cloud, stock_location, inventory, product, pricing, promotion, customer,
sales_channel, cart, region, api_key, store, tax, currency, payment, order, settings,
translation, auth, user, fulfillment, notification, search, cache, event_bus,
workflows, locking, file` — plus module **link tables** (cart↔payment, cart↔promotion,
order↔cart/fulfillment/payment/promotion, product↔sales_channel/shipping_profile,
variant↔inventory/price_set, region↔payment_provider, etc.), the `product_v1` search
index, and seed data (regions, tax regions, stock location, fulfillment, demo products,
inventory levels) from `src/migration-scripts/`.

## Connection proof

```bash
docker exec inkhub_postgres psql -U postgres -d inkhub_medusa -t -c "SELECT count(*) FROM mikro_orm_migrations;"
# -> 189
docker exec inkhub_redis redis-cli ping   # -> PONG (workflow engine backend)
```

## Custom-module workflow (mandatory)

1. Edit the model in `apps/backend/src/modules/<name>/models/`.
2. Generate (never hand-write core diffs): `cd apps/backend && pnpm exec medusa db:generate <name>`.
3. Review the generated file under `src/modules/<name>/migrations/`, then `pnpm exec medusa db:migrate`.
4. **Never rewrite a migration that has already run** (dev or otherwise) — add a new one.

## Data safety

- Volumes: Postgres data persists in `inkhub_postgres_data` across `docker compose down`.
  `docker compose down -v` **destroys it** — treat as destructive, confirm first.
- Backup (local): `docker exec inkhub_postgres pg_dump -U postgres inkhub_medusa > backup.sql`
- Restore: fresh `up -d`, then `psql`/import into `inkhub_medusa` + `db:migrate` to confirm ledger agreement.
- `.env` (with `DATABASE_URL`) is gitignored; connection strings never go in docs, code, or chat.

## Shopify migration data posture (preview — full plan in SHOPIFY-MIGRATION.md)

- Preserve original Shopify IDs in dedicated migration-mapping records (not by hijacking Medusa PKs).
- Imports must be **resumable + idempotent** (cursor pagination, upserts keyed on mapping table).
- Keep import logs + validation reports per batch; reconcile counts (products, variants, customers, orders).
- Never create two live order sources: Shopify stays the order truth until cutover is declared.

## Redis keyspaces (local, verified 2026-12-01)

- `sess:*` — admin/customer sessions.
- `bull:medusa-workflows:*`, `bull:medusa-workflows-jobs:*`, `bull:workflows-cleaner:*` — workflow engine queues.
- `RedisEventBusService:events-queue:*` — event bus queue.
- `medusa_lock:*` — distributed locks via `locking-redis` (default provider).
