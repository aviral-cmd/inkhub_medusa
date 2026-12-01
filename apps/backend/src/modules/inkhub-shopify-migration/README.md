# inkhub-shopify-migration (connection foundation, Part 5)

Read-only Shopify Admin GraphQL connector. No writes, no mutations, no webhooks, no import workflows yet.

Module key: `inkhubShopifyMigration` (camelCase, never kebab-case). Registered in `medusa-config.ts`.

## Files

- `shopify-client.ts` — pure client: config validation, version pinning, 30s timeout, cursor pagination, throttle awareness, retry with backoff, GraphQL error handling, mutation refusal. Never logs tokens.
- `service.ts` — module service: `probe()`, `probeWithProducts()`, `query()`, `paginate()`, `getEndpoint()`, `getApiVersion()`.
- `index.ts` — module definition.

## Configuration (local `.env` only, never commit)

```bash
SHOPIFY_STORE_DOMAIN=your-store.myshopify.com
SHOPIFY_CLIENT_ID=PASTE_IN_YOUR_OWN_TERMINAL
SHOPIFY_CLIENT_SECRET=PASTE_IN_YOUR_OWN_TERMINAL
SHOPIFY_API_VERSION=2026-10
```

Client ID + secret come from the Dev Dashboard app settings. The connector
exchanges them via Client Credentials Grant (`POST
https://{store}/admin/oauth/access_token`, form-urlencoded
`grant_type=client_credentials`), caches the 24h token in server memory, and
refreshes shortly before expiry. No `SHOPIFY_ADMIN_ACCESS_TOKEN` is used.

Placeholders live in `apps/backend/.env.template`. Real values live only in `apps/backend/.env` (gitignored).

## Running the probe (read-only, no PII)

```powershell
cd apps/backend
pnpm exec medusa exec ./src/scripts/shopify-probe.ts
```

Expected when credentials are set: `shopName`, `apiVersion: 2026-10`, throttle status, `firstProductId` or `null`. No products, customers, or orders are imported.

Expected when credentials are missing: a clear `SHOPIFY_* is not set` error with local setup instructions. The script never prints token values.
