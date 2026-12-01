# INKHUB Shopify Connector — Audit + Architecture (Phase A)

Status: Phase A audit complete. No Shopify connection. No code written. No DB writes.

This document records what exists today and the architecture the connector must follow. It is the parent of `SHOPIFY-PERMISSIONS.md`, `SHOPIFY-DATA-MAPPING.md`, `SHOPIFY-IMPORT-PLAN.md`.

## 1. Audit findings (verified 2026-12-01)

### Runtime

- Medusa `2.23.1`, Node `24.20.0`, pnpm `10.11.1`, PostgreSQL `15` (`inkhub_postgres`), Redis `7` (`inkhub_redis`).
- Backend live: `GET /health` → `OK`, `GET /app` → `200`.
- `docker compose ps`: postgres + redis `Up (healthy)`.

### `apps/backend/medusa-config.ts` (actual file, full)

- `projectConfig`: `databaseUrl` (`DATABASE_URL`), `redisUrl` (`REDIS_URL`), `http.storeCors` (`STORE_CORS`), `adminCors` (`ADMIN_CORS`), `authCors` (`AUTH_CORS`), `jwtSecret` (`JWT_SECRET`), `cookieSecret` (`COOKIE_SECRET`). No hardcoding, all from env.
- `modules`:
  - `@medusajs/medusa/event-bus-redis` with `redisUrl: EVENTS_REDIS_URL`
  - `@medusajs/medusa/locking` with provider `locking-redis` (`is_default: true`, `LOCKING_REDIS_URL`)
  - `@medusajs/medusa/workflow-engine-redis` with `redis.redisUrl: WE_REDIS_URL`
- No custom modules registered. No providers. No Shopify references.

### Env conventions (`apps/backend/.env.template` is canonical)

- `.env` is gitignored and machine-local. Never commit, print, or share secrets.
- Keys (names only): `MEDUSA_ADMIN_ONBOARDING_TYPE`, `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS`, `REDIS_URL`, `JWT_SECRET`, `COOKIE_SECRET`, `AUTH_MFA_ENCRYPTION_KEY`, `DATABASE_URL`, `DB_NAME`, `EVENTS_REDIS_URL`, `LOCKING_REDIS_URL`, `WE_REDIS_URL`.
- Secrets are `randomBytes(32)` hex, one per secret per environment. Local Redis URLs all point at `redis://localhost:6379`; production may split them.
- Future Shopify keys must follow the same pattern and be appended to `.env.template` as placeholders only (see `SHOPIFY-PERMISSIONS.md`). No real values in docs, logs, or chat.

### Core modules present (no custom modules)

- `src/modules/` contains only `README.md`. Zero custom models, services, migrations, or links.
- Core modules from `db:migrate` (189 rows in `mikro_orm_migrations`): `cloud, stock_location, inventory, product, pricing, promotion, customer, cart, region, api_key, store, tax, currency, payment, order, settings, translation, auth, user, fulfillment, notification, search, cache, event_bus, workflows, locking, file`, plus link tables (`cart↔payment`, `order↔cart/fulfillment/payment/promotion`, `product↔sales_channel/shipping_profile`, `variant↔inventory/price_set`, `region↔payment_provider`, etc.), the `product` search index, and seed data.
- No tables matching `%shopify%`, `%migration%` (except internal `mikro_orm_migrations`, `link_module_migrations`, `script_migrations`), or `%sync%` (except `search_index_sync`).

### Live data counts (read-only `psql`, 2026-12-01)

- `region`: 2 rows — `Europe / eur` (`reg_01M8RTR5XBEZBVRJQFWHPX10QK`) and `India / inr` (`reg_01M8RWEH014ZXPRSHS29M1DKFE`, created 2026-12-01 via `createRegionsWorkflow` with `automatic_taxes: false` and country `in`). Reconciled 2026-12-01: the original Phase A gap (no India region) is closed; INR pricing, India stock location, and GST rates remain open (see gap 1).
- `currency`: 128 rows (includes `inr`, `eur`, `usd`).
- `stock_location`: 1 row — `European Warehouse` (Copenhagen, DK). No India location yet.
- `product`: 4 rows (demo seeds: T-shirt, Sweatshirt, Sweatpants, Shorts). `product_variant`: 20 rows. `product_category`: 4 rows. `product_collection`: 0 rows.
- `inventory_item`: 20 rows. `inventory_level`: 20 rows, all `stocked_quantity = 1000000` (seed dummy, not real quantities).
- `customer`: 0 rows. `order`: 0 rows (table `public."order"`).
- Conclusion: the backend holds only starter seed data. The seed products must be cleaned before real migration (roadmap Phase 2 seed cleanup, deletion awaits approval — do not delete in Phase A).

### Region / currency / tax / fulfillment (from `src/migration-scripts/initial-data-seed.ts`)

- Store: `Default Store`, `supported_currencies: [eur (default), usd, inr]` (`inr` added 2026-12-01 via `updateStoresWorkflow`, non-default), `Default Sales Channel` + `Default Publishable API Key` linked.
- Region `Europe`: `payment_providers: [pp_system_default]`, `metadata: DEFAULT_REGION_STORE_POLICIES` (`return_window_days: 30, free_returns: false, shipping_rate: 10, handling_days_min: 0, handling_days_max: 1, transit_days_min: 2, transit_days_max: 3` from `src/lib/region-store-policies.ts`). Verified 2026-12-01: Europe has 7 assigned countries in `region_country` (`de, dk, es, fr, gb, it, se`); 242 rows remain unassigned (NULL). The same 7 codes are the EU *tax regions* (`tax_region`, provider `tp_system`).
- Tax regions for the 7 countries with `tp_system`. Fulfillment: `manual_manual` provider, `European Warehouse delivery` fulfillment set, service zone `Europe`, shipping options `Standard` + `Express` (flat 10 `eur`/`usd`/region price, rules `enabled_in_store=true, is_return=false`).
- Gap: no GST behavior, no INR pricing, no India stock location. Rates await CA confirmation per roadmap — do not activate in connector work.

### Inventory configuration

- `inventory` + `stock_location` core modules only. One location, dummy levels (see counts above). No reservations, no transfers, no custom inventory logic.
- `src/search/product.ts` indexes products for `/store/search` (fields: title, description, handle, thumbnail, status, categories, tags, options, pricing). No Shopify fields. Re-index triggers on product/variant/option/tag/category/sales-channel events. Price-list caveats are documented inline as TODOs.

### API / workflows / links / jobs / subscribers / admin

- `src/api/`: only placeholders — `store/custom/route.ts`, `admin/custom/route.ts`, `middlewares.ts` (`POST /store/search` with `configureStoreSearch`), `README.md`. No Shopify routes, no webhook routes.
- `src/workflows/`, `src/links/`, `src/jobs/`, `src/subscribers/`: only `README.md` each. All future mutations must use `core-flows` workflows (`createProductsWorkflow`, `createInventoryLevelsWorkflow`, etc.), never raw service calls from routes. Only `GET, POST, DELETE` methods. Business validation belongs in workflow steps, not routes.
- `src/scripts/seed-demo-products.ts`: demo seeding only. `src/admin/`: default dashboard scaffolding (`i18n`, `vite-env`, `tsconfig`), no custom widgets for migration yet.
- Prices are stored as-is in Medusa (e.g. `10` means 10 units of the currency, not cents). Never multiply/divide by 100.

### Redis configuration

- Three explicit Redis modules (see `medusa-config.ts` above). Local keyspaces verified: `sess:*`, `bull:medusa-workflows:*`, `RedisEventBusService:events-queue:*`, `medusa_lock:*`. No fake-Redis warning. No Shopify queues.

## 2. Architecture (to be built in Phase C onward, not now)

### Layering (mandatory, per `building-with-medusa`)

```text
Shopify Admin GraphQL (read-only)
  -> apps/backend/src/modules/inkhub-shopify-migration/ (isolated)
       ShopifyGraphqlClient (auth, version, pagination, throttle, retry, timeout, logging)
       + sync state (map + run + failure records, see DATA-MAPPING)
  -> Medusa workflows (core-flows + thin custom workflows for mapping/upsert)
  -> Medusa core modules (product, inventory, pricing, etc.)
  -> validation reports (counts, diffs, unmapped fields)
```

Rules:

- Module name must be camelCase (`inkhubShopifyMigration` as the module key; directory `inkhub-shopify-migration`). Never use dashes in the module key.
- No Shopify logic in Medusa core, routes, or unrelated modules. The migration module owns all Shopify shapes, GIDs, cursors, and rate-limit handling.
- All writes go through workflows. Routes (admin-only, added later) only resolve and run workflows. No `PUT/PATCH`. No dynamic `await import()` in route bodies. Zod via `@medusajs/framework/zod`.
- Never modify Medusa core tables directly. Mapping lives in the migration module's own tables.
- Never call Shopify from seed scripts or migration scripts that run on every `db:migrate`. Sync runs only via explicit admin invocation or scheduled jobs added after validation.

### Shopify GraphQL client responsibilities (future)

- Base URL: `https://{store}.myshopify.com/admin/api/{version}/graphql.json` with version `2026-10` (see PERMISSIONS doc). Header `X-Shopify-Access-Token` from env, never logged.
- Cursor pagination (`first: 250`, `after`), cost-based throttling (`extensions.cost.throttleStatus`), `Retry-After` respect, retry with exponential backoff + jitter on `429/5xx`/network errors (e.g. up to 5 attempts), 30s request timeout.
- Structured logs: entity, cursor prefix, counts, duration, error code — never tokens, PII, or full payloads.
- Safe connectivity probe before any import: `shop { name }` + `products(first: 1) { edges { node { id } } }`-style minimal query. Fail closed on auth/scope errors with actionable messages (missing scope vs bad token vs wrong version).

### Import orchestration (future)

- One `shopify_sync_run` row per execution (scope, filters, cursor checkpoint, status). Resume from stored cursor after crash.
- Upserts keyed on `shopify_sync_map(shopify_gid)` — never re-create on re-run. Record per-record success/failure with Shopify GID, Medusa ID, error, timestamp.
- Dry-run default: diff/validate before any Medusa write. Every batch emits a validation report (see IMPORT-PLAN).
- No customer/order imports without explicit human approval. No webhooks until product/catalog validation passes. Shopify remains order truth until declared cutover.

### What Phase A explicitly does not do

- No Shopify app created. No tokens requested or stored. No network calls to Shopify.
- No new module, tables, migrations, workflows, routes, or jobs.
- No deletions, no seed cleanup, no region changes, no inventory edits.
- No customer/order data touched.

## 3. Open gaps / risks for later phases

1. `IN / INR` region now exists (created 2026-12-01, see §1). Still missing: India stock location, GST rates, and INR pricing. Required before reconciliation can pass; needs CA + human approval, not part of connector code.
2. Seed demo data (4 products, 20 variants, dummy inventory `1000000`) will collide with real SKUs/handles if not cleaned. Deletion awaits approval.
3. Custom tattoo data (size, placement, artwork refs, templates) has no Medusa home yet. Default to `metadata` + future `modules/tattoo`; see DATA-MAPPING for the unmapped-field policy.
4. Smart-collection rules, Shopify-specific discount types, and theme/blog presentation have no exact Medusa equivalents. Document differences instead of fabricating parity.
5. Shopify file URLs are ephemeral. A future media-download pass (local → S3/R2 via file module) is required; do not assume permanent hotlinking.

Next: `SHOPIFY-PERMISSIONS.md` (scopes + custom-app steps + env template), `SHOPIFY-DATA-MAPPING.md` (entity maps + mapping-table design), `SHOPIFY-IMPORT-PLAN.md` (ordered execution + gates + validation format).
