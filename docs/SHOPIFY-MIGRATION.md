# INKHUB Shopify Migration Strategy (FUTURE PHASE — NOT STARTED)

> Hard rule: the Shopify store (https://www.inkhub.in/) stays live and untouched.
> No Shopify connection, no webhooks, no DNS/checkout changes until the Medusa
> backend + replacement checkout are fully built and tested. This document is a
> plan, not an execution log.

## Principles

1. **Read-only first.** The integration service authenticates to Shopify Admin GraphQL
   with minimum scopes and performs reads only. No product/order/customer writes.
2. **One source of truth for live orders at all times.** Shopify owns live orders until
   a declared cutover; Medusa never double-counts. Historical orders import as
   records for reporting/history, flagged by origin.
3. **Idempotent + resumable.** Every importer pages with cursors, checkpoints progress,
   and upserts keyed on a mapping table — safe to re-run after any failure.
4. **Mapped, not hijacked.** Original Shopify IDs live in `shopify_*` mapping records
   alongside Medusa IDs. Medusa PKs stay Medusa-owned.
5. **Validated.** Each batch emits an import log + validation report (expected vs
   imported vs skipped, with reasons). Reconciliation queries per entity.

## Scope (when the phase begins)

Products, variants, collections, inventory levels, customers, historical orders,
discounts, metafields, product images/files, pages + blog content where feasible.

## Phased approach

1. **Connector skeleton** — isolated service/module with Shopify GraphQL client,
   rate-limit handling (throttle + backoff), cursor pagination helpers. Stubbed data first.
2. **Mapping layer** — `shopify_sync_map(shopify_gid, entity, medusa_id, checksum, synced_at)`
   + per-run `shopify_sync_run` logs. Upsert logic keyed on the map.
3. **Catalog import** (products → variants → images → collections → metafields → inventory).
   Validate counts + spot-check storefront-critical fields (tattoo sizes, options).
4. **Customers + history** (customers → addresses → historical orders, flagged `origin: shopify`).
5. **Discounts + content** (price rules → promotions; pages/blogs → CMS models).
6. **Reconciliation + webhooks** — scheduled re-sync jobs; webhooks only after read paths
   are proven, and never for live-order dual-write.
7. **Cutover rehearsal** on a staging clone, then a declared cutover window.

## Guardrails

-Import runs default to dry-run diffs before any write.
- Never touch Shopify checkout, DNS, GoKwik, or themes from this project.
- PII (customers) stays in the DB + encrypted backups; no IDs or personal data in logs/reports.
