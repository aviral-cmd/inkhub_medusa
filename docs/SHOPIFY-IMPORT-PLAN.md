# Shopify Import Plan — Ordered Execution + Gates (Phase A)

Status: plan only. No imports run. No webhooks built. Customer/order phases are gated on explicit human approval.

Safety invariants (non-negotiable, all phases):

- Shopify stays live and untouched. No Shopify writes, no checkout/DNS/theme changes, no GoKwik changes.
- Medusa is the destination. Never delete or overwrite existing Medusa data to make an import fit. Handle conflicts by namespacing + reporting.
- Every import is resumable (cursor checkpoint in `shopify_sync_run`) and idempotent (upsert keyed on `shopify_sync_map.shopify_gid`).
- Dry-run diffs before writes. No customer/order data without written approval in this repo's thread. No emails, captures, refunds, fulfillments, or shipping notifications triggered by migration code.

## 1. Execution order

| Step | Scope | Gate before starting | Output |
| --- | --- | --- | --- |
| 0 | Phase A audit + these 4 docs | None (this phase) | `SHOPIFY-CONNECTOR.md`, `SHOPIFY-PERMISSIONS.md`, `SHOPIFY-DATA-MAPPING.md`, `SHOPIFY-IMPORT-PLAN.md` |
| 1 | Custom app installed, scopes verified (`currentAppInstallation`), `.env` set locally | Human confirms section 6 of PERMISSIONS doc | Scope list, no token shared |
| 2 | Connector skeleton (`inkhub-shopify-migration` module, GraphQL client, probe) | Step 1 done | Probe pass (`shop + products(first:1)`) |
| 3 | Mapping tables (`shopify_sync_map/run/failure`) via `db:generate` + `db:migrate` | Step 2 probe passes | 3 tables, migrations reviewed |
| 4 | Product import (Phase E) | Steps 2–3 done + approval to import products | Products/variants/prices/images/options/metafields in Medusa |
| 5 | Collections + inventory (Phase F) | Step 4 validation reviewed | Collections, links, locations, levels (no invented quantities) |
| 6 | Product validation report (Phase G) | Steps 4–5 complete | Gate report — must pass before any customer/order work |
| 7 | Customers + historical orders (Phase H) | Explicit approval of step 6 + protected-data access confirmed | Historical records flagged `origin: shopify`, no notifications |
| 8 | Discounts + content | Step 6 passes (can parallel step 7 with separate approval) | Promotions drafts (inactive by default), CMS/page records |
| 9 | Reconciliation + temporary webhooks (Phase I) | Steps 6–8 verified | Signature-verified, idempotent, deduplicated webhook handlers + scheduled re-sync |
| 10 | Cutover rehearsal on staging clone | All validations green | Rehearsal log, then declared cutover window (separate plan) |

Seed cleanup (`4` demo products, `20` dummy inventory levels at `1000000`) and India location + GST activation + INR pricing are prerequisites for meaningful reconciliation. The `IN/INR` region itself is done (created 2026-12-01). All remaining items need explicit approval and live outside the connector module. Do not bundle deletions into import code.

## 2. Per-batch runbook (applies to every scope)

1. Create `shopify_sync_run(scope, filters)` with status `running`.
2. Page Shopify with `first: 250, after: cursor`, persisting `endCursor` after each page. On `429/5xx`/network error: backoff (`1s, 2s, 4s, 8s, 16s` + jitter, max 5), respect `Retry-After` and `throttleStatus.available`. On crash: resume from stored cursor.
3. For each node: compute checksum → look up `shopify_sync_map` → skip if unchanged, else run the Medusa workflow (e.g. `createProductsWorkflow` / `updateProductsWorkflow` for products; equivalent core-flows for others) → write map row → record failures individually without aborting the batch.
4. Finish run: set `finished_at`, `status`, aggregate stats. Emit the validation report for the scope.
5. Never proceed to the next scope if the current report has unresolved `failed` rows above the agreed threshold (default: zero unresolved failures for products; thresholds for later scopes set at gate review).

Rate-limit posture: sequential paging per scope initially (no parallel page fetch). Parallelize only after throttle headroom is proven, and never against customer/order scopes without approval.

## 3. Validation report format (Phase G gate + every scope)

Each report is a Markdown file + JSON stats, stored outside the DB (e.g. `docs/import-reports/<scope>-<date>.md`), with PII redacted:

- Totals: Shopify fetched vs Medusa created / updated / skipped-unchanged / failed / duplicates-prevented (via map hits).
- Field coverage: products, variants, SKUs (null vs conflict), prices (by currency), options, collections, images, metafields (mapped vs unmapped), inventory references.
- Missing-field list: required Medusa fields with no Shopify source (with decision: default / leave null / block).
- Unmapped-metafield list: namespace/key/type/count/proposed target (per DATA-MAPPING section 4).
- Inventory check: Shopify `available` vs Medusa `stocked_quantity` per mapped location; flag any location without a Medusa counterpart.
- Reconciliation queries (examples, read-only):
  - `SELECT entity, count(*) FROM shopify_sync_map GROUP BY entity`
  - `SELECT status, count(*) FROM shopify_sync_run GROUP BY status`
  - `SELECT entity, count(*) FROM shopify_sync_failure WHERE resolved_at IS NULL GROUP BY entity`
  - Medusa-side: product/variant counts, null-SKU count, duplicate-handle resolutions, price-less variants.

Gate rule: Phase G passes only when `failed = 0` (or every failure has a documented resolution), every fetched field is mapped or listed as unmapped, and inventory references resolve to real locations. The human explicitly approves this report before Phase H is unblocked.

## 4. Customer/order safeguards (Phase H, gated)

- Separate approval required even after Phase G passes. State in the approval: scope (customers only vs customers+orders), date range, and whether marketing consent is included.
- No customer emails, password resets, or marketing opt-ins triggered. Passwords are not migratable — document reset/OTP path.
- Historical orders use supported Medusa mechanisms only; deltas from exact Shopify state are documented per order type, not fabricated. No payment/fulfillment side effects.
- PII handling: encrypted storage + backups, no PII in logs/reports/chat, test/prod separation, access logging, minimum-data principle.

## 5. Webhooks (Phase I, after migration is verified)

- Events to evaluate: product create/update, inventory level/location changes, collection changes, customer create/update, order create/update, refund/fulfillment updates.
- Requirements per endpoint (`src/api/hooks/*`, added later): verify HMAC signature, deduplicate by Shopify event ID, persist processing status, idempotent handlers (map-keyed upserts), out-of-order tolerance (compare `updated_at` before overwrite), retries with backoff, scheduled reconciliation to catch missed events.
- Order-truth rule: Shopify owns live orders until declared cutover. Webhooks never create competing live orders in Medusa; historical sync stays append-only until the cutover plan explicitly switches truth.

## 6. Cutover boundary (Phase J, not this task)

- `live Shopify → migration period → Next.js + Medusa → independent INKHUB platform`. The future storefront talks to Medusa, never to Shopify Storefront APIs for commerce truth.
- GoKwik, KwikPass, FShip, Interakt, and other vendors are evaluated separately per `INTEGRATIONS.md`. No vendor is disabled or switched as part of migration work.
- DNS/checkout switch is a separate declared-cutover plan with rehearsal on a staging clone. Not designed here.

## 7. Approvals needed to leave Phase A

1. Confirm these 4 docs reflect the intended scope and safety rules.
2. Confirm the minimal scope set in `SHOPIFY-PERMISSIONS.md` (including `read_all_orders` + protected-data requests).
3. Authorize Phase B (custom-app creation is done by you) and Phase C (connector skeleton + probe only, still no product import).
4. Product import (Phase E) needs a second explicit approval after the probe passes. Customer/order import (Phase H) needs a third, after the Phase G report.

No further code, migrations, or network calls to Shopify happen until approval 3 is given.
