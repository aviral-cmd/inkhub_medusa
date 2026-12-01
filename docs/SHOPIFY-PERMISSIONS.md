# Shopify Permissions — Custom App + Read-Only Scopes (Phase A, revised 2026-12-01)

Status: planning only. No app created. No tokens issued. No scopes granted yet.

Initial connection (approved 2026-12-01): product-only — `read_products`, `read_inventory`, `read_locations`. `read_files`, `read_metaobjects`, `read_metaobject_definitions` are optional extras requiring a demonstrated need. No customer, order, draft-order, fulfillment, returns, or discount scopes yet.

Target API version: `2026-10` (latest stable as of 2026-12-01, supported until 2027-10-16, re-verified 2026-12-01 via Shopify versioning docs). Also stable: `2026-01`, `2026-04`, `2026-07`. Release candidate `2027-01` is not for production. REST Admin API is legacy — use GraphQL Admin only. Always pin the version in the URL: `https://{store}.myshopify.com/admin/api/2026-10/graphql.json`.

## 1. Minimum read-only scopes — split into Initial vs Deferred

Request only what the current phase needs. Write scopes are out of scope — do not request them. Each scope below is `read_*`; any `write_*` variant also grants read, so requesting `write_*` would violate the read-only safety rule.

### Table A — Initial custom-app install (product-only connection)

Install the custom app with exactly these required scopes. Do not add anything else without a demonstrated need and explicit approval.

| Scope | What it unlocks (GraphQL Admin) | Needed for |
| --- | --- | --- |
| `read_products` | `Product`, `ProductVariant`, `Collection`, `ResourceFeedback`; options, images, SEO, status, vendor/type/tags | Phase E products, Phase F collections |
| `read_inventory` | `InventoryItem`, `InventoryLevel` | Phase F quantities |
| `read_locations` | `Location` | Phase F location mapping |

Optional additional scopes (request only with a demonstrated need, otherwise omit):

| Scope | Gating rule |
| --- | --- |
| `read_files` | Only if product media must come from the `files` query (`GenericFile`, `MediaImage`, `Video`, `Model3d`) rather than product `media`. Demonstrate the gap first. |
| `read_metaobjects`, `read_metaobject_definitions` | Only if relevant product metafields / tattoo data are stored as metaobjects. Demonstrate with a sample GID first. |
| `read_publications` | Only if `resourcePublications` visibility checks are needed beyond `read_products`. Demonstrate the gap first. |

### Table B — Deferred (request later, each needs separate approval; do NOT include in the initial install)

| Scope | What it unlocks (GraphQL Admin) | Needed for |
| --- | --- | --- |
| `read_content` | `Article`, `Blog`, `Comment`, `Page` | Content/pages/blogs, only if in migration scope (deferred) |
| `read_markets`, `read_translations` | `Market`, `Translation`/`TranslatableResource` | Multi-market + translated fields, if used (deferred) |
| `read_discounts` | `DiscountAutomaticNode`, `DiscountCodeNode` | Discounts (note: `read_price_rules` was removed in `2026-10`; use discount types) (deferred) |
| `read_customers` | `Customer`, addresses, segments (protected data, see section 2) | Phase H customers — request later with explicit approval |
| `read_orders`, `read_all_orders` | `Order`, `Fulfillment`, `OrderTransaction`, `AbandonedCheckout` (last 60 days by default; `read_all_orders` extends to history) | Phase H historical orders — request later with explicit approval |
| `read_draft_orders` | `DraftOrder` | Only if INKHUB uses draft orders; otherwise omit |
| `read_fulfillments` | `FulfillmentService` config | Fulfillment-service mapping; order fulfillments themselves come via `read_orders` (deferred) |
| `read_returns` | `Return`, `ReverseDelivery`, `ReverseFulfillmentOrder` | Refund/return history on historical orders (deferred) |

Omit unless proven needed: `read_gift_cards`, `read_marketing_events`, `read_shipping` (carrier services), `read_themes`, `read_script_tags`, `read_pixels`, payments/tax/finance scopes, B2B/company scopes, subscription scopes. If the live store uses subscriptions, gift cards, or B2B companies, re-evaluate before Phase H.

`read_product_listings` is an alternative to `read_products` on some fields (`publishedOnCurrentChannel`, full sync). Prefer `read_products` + `read_publications`.

## 2. Protected customer data + `read_all_orders` approval

> Scope note (approved 2026-12-01): this section applies to **Phase H only**.
> The initial product-only install requests none of these scopes — do not submit
> protected-data or `read_all_orders` requests yet.

### Protected customer data (Level 2)

Customers and orders are protected customer data. Name, address (line 1/2, geo, zip in billing/shipping), email, and phone are individually protected fields.

- Admin-created custom apps (the path you will use: store Admin → Apps → Develop apps): Level 1 is always available. Level 2 availability varies by plan. Verify in the Admin UI when creating the app; if fields are redacted (`null` + `errors[].message` about approval), stop and resolve access before Phase H.
- Partner Dashboard custom apps: request via Dev Dashboard → Apps → Settings → Access requests → Protected customer data (select Customer data + required fields + data-protection details). Development stores work after save without review; production use needs review.
- Behavior on missing approval: HTTP `200` with `data.<field>: null` + `errors` explaining the redaction. Treat any redaction as a gate failure — do not proceed with partial PII.

Level 1 + 2 handling rules (already committed in `SHOPIFY-MIGRATION.md` guardrails, restated here): PII stays in the DB + encrypted backups; never in logs, reports, or chat; keep test and production data separate; encrypt backups; limit staff access; log access.

### Historical orders beyond 60 days

- `read_orders` alone covers only orders from the last 60 days.
- Add `read_all_orders` alongside `read_orders` to reach older orders. `read_all_orders` grants nothing on its own.
- Apps created under a merchant org for that org's stores: add the scope to the app version and release — no separate Shopify approval.
- Apps created under a Partner org: Dev Dashboard → Access requests → Read all orders → describe the migration use case → wait for approval before declaring the scope.
- INKHUB needs full history, so request it when Phase H is approved (not at initial install).

## 3. Custom-app creation (human steps — you do this in Shopify Admin)

I will not create the app. Follow these steps in `https://www.inkhub.in` admin (or the store's admin domain):

1. Open Apps → Develop apps (enable if prompted) → Create an app. Name it `INKHUB Medusa Migration (read-only)`.
2. Admin API access scopes: select exactly the Table A scopes in section 1 (initial install only). Do not add Table B scopes, and do not add any `write_*` scope.
3. Not applicable to the initial product-only install (no customer/order scopes are requested, so no such prompt appears). Only if a later approved phase adds customer/order scopes: complete the access-request forms with the migration justification (read-only historical import, no emails/notifications, encrypted storage).
4. Install the app on the store. Copy the Admin API access token (shown once, starts with `shpat_`).
5. Pin API version `2026-10` in the app version settings if the UI exposes it; otherwise the connector pins it per-request URL.
6. Verify granted scopes with this read-only query (GraphiQL in the custom-app dashboard or any GraphQL client with the token):

```graphql
{
  currentAppInstallation {
    accessScopes { handle description }
  }
  shop { name myshopifyDomain }
}
```

Expected: every scope from section 1 appears in `accessScopes`. If any is missing or redacted, fix the app configuration before handing off — do not proceed to connector testing.

## 4. Local env template (placeholders only)

Append to `apps/backend/.env.template` when Phase B begins (do not add real values to the template):

```bash
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_ADMIN_ACCESS_TOKEN=REPLACE_WITH_TOKEN_FROM_SHOPIFY_ADMIN
SHOPIFY_API_VERSION=2026-10
```

Rules for the real `.env` (gitignored):

- Enter values locally in `apps/backend/.env` in your own terminal. Never paste the token into chat, docs, tickets, or logs.
- Format: `SHOPIFY_STORE_DOMAIN` is the `*.myshopify.com` host only (no `https://`, no path). `SHOPIFY_API_VERSION` stays `2026-10` unless Shopify retires it.
- Rotation: if the token is ever exposed, revoke it in Shopify Admin (Develop apps → app → API credentials → revoke) and issue a new one. No code changes needed.
- The connector (Phase C) reads these via `loadEnv` + `process.env` and fails fast with a non-secret error if any is missing (`SHOPIFY_STORE_DOMAIN is not set`, never echoing the value).

## 5. Connectivity probe (Phase C, for reference — do not run yet)

After the app exists and `.env` is set, the connector will run this minimal probe before any import:

```graphql
query Probe { shop { name } products(first: 1) { edges { node { id title } } } }
```

Pass criteria: HTTP 200, no `errors`, `extensions.cost.throttleStatus` present, granted scopes cover the query. Any `ACCESS_DENIED` / scope error fails closed with guidance (which scope, where to add it). No product data is written during the probe.

## 6. What to hand back before Phase C starts

1. Confirmation the custom app is installed with exactly the three Table A scopes (`read_products`, `read_inventory`, `read_locations`).
2. Output of the `currentAppInstallation.accessScopes` query (handle list only, no token).
3. Confirmation that `SHOPIFY_STORE_DOMAIN` + `SHOPIFY_API_VERSION=2026-10` are set locally (do not share the token value).
4. Phase H only (none expected at initial install): any Shopify approval emails/decisions for `read_all_orders` and protected customer fields.

Without these four, Phase C stays blocked by design.
