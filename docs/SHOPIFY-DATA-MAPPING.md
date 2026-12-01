# Shopify → Medusa Data Mapping (Phase A)

Status: design only. No tables created. No migrations generated. No data imported.

Principle: Shopify GIDs are preserved in the migration module's own mapping records. Medusa primary keys stay Medusa-owned. Never hijack `id`, `handle`, or `sku` to store Shopify IDs.

## 1. Mapping infrastructure (to be built in Phase D, designed here)

Three tables in the future `inkhubShopifyMigration` module. Names below are proposed; exact model definitions require the `custom-modules` reference before implementation.

### `shopify_sync_map` (one row per migrated object)

- `id` (Medusa PK), `shopify_gid` (unique, e.g. `gid://shopify/Product/123`), `shopify_id` (numeric string for readability), `entity` (`product|variant|collection|inventory_item|location|customer|order|discount|metafield|file|page|blog|article`), `medusa_id` (target ID), `medusa_entity`, `checksum` (hash of source payload for change detection), `synced_at`, `created_at`, `updated_at`.
- Unique constraints: `shopify_gid` globally unique; `(entity, medusa_id)` indexed for reverse lookup.
- Upsert rule: `find by shopify_gid → if exists and checksum equal, skip; if checksum differs, update Medusa record; else create + insert map row` in one workflow transaction.

### `shopify_sync_run` (one row per execution)

- `id`, `scope` (`products|collections|inventory|customers|orders|discounts|content`), `started_at`, `finished_at`, `status` (`running|succeeded|failed|paused`), `cursor` (last successful GraphQL `endCursor`), `stats` (JSON: fetched/created/updated/skipped/failed), `error` (last error, no secrets/PII).

### `shopify_sync_failure` (one row per failed record)

- `id`, `run_id`, `shopify_gid`, `entity`, `operation`, `message`, `retry_count`, `resolved_at`. PII redacted (IDs only, no names/emails/addresses).

Resume: restart from `shopify_sync_run.cursor`. Re-run safety: map lookup first, so re-running never duplicates. Validation reports join these three tables (see IMPORT-PLAN).

Do not create these as raw SQL. Use `defineLink`-free standalone module models + `db:generate inkhub-shopify-migration` + `db:migrate`. Never rewrite a migration that already ran.

## 2. Entity maps

Conventions: `Shopify → Medusa`. `metadata` means Medusa `metadata` JSON on the target. `external_id` is used only where Medusa natively supports it; the map table is still the source of truth.

### Products (`Product` → `product`)

| Shopify | Medusa | Notes |
| --- | --- | --- |
| `id` (GID) | `shopify_sync_map` | Never stored in `product.id` |
| `title` | `title` | Required |
| `descriptionHtml` | `description` | Store HTML as-is; sanitization is a storefront concern |
| `handle` | `handle` (unique) | On conflict with seed data, suffix `-shopify-<shortid>` and record in validation report; do not overwrite existing products |
| `status` (`ACTIVE/DRAFT/ARCHIVED`) | `status` (`published/draft/...`) | `ARCHIVED` → draft + `metadata.shopify_archived: true` |
| `vendor` | `metadata.shopify_vendor` | No native vendor field; keep searchable via metadata + search index later |
| `productType` | product type / `metadata.shopify_product_type` | Use core product type if present, else metadata |
| `tags` | `tags[]` (create-or-link by value) | Preserve all tags |
| `options[].name/values` | `options[]` + `option values` | Option names are case-sensitive; preserve exactly |
| `featuredMedia` + `media[]` | `images[]` (`url`) | Keep original URL in `metadata.shopify_media_url`; plan local download later (URLs are not permanent) |
| `seo.title/description` | `metadata.shopify_seo_*` | No native SEO fields on product core |
| `metafields` | `metadata.*` or Tattoo module (see section 3) | Never drop silently |

### Variants (`ProductVariant` → `product variant`)

| Shopify | Medusa | Notes |
| --- | --- | --- |
| `id` (GID) | `shopify_sync_map` | |
| `title`, `selectedOptions` | `title`, option-value links | Rebuild option links by name, not position |
| `sku` | `sku` (unique nullable) | Empty Shopify SKU → `null`, never empty string; on conflict, keep existing row and log failure, do not overwrite |
| `barcode` | `barcode` / `ean` / `upc` | Map by barcode type where determinable, else `barcode` |
| `price`, `compareAtPrice` | `prices[]` (`amount` as-is, `currency_code` lowercased) | Prices stored as-is (e.g. `499.00`, not paise/cents). Region vs currency-price decision per pricing config; default to currency prices for `eur` + future `inr` |
| `inventoryItem.id` | variant↔inventory link + `shopify_sync_map` | Quantity lives on inventory levels, never invented on the variant |
| `weight`, `weightUnit` | `weight` + metadata unit | Normalize units explicitly and record conversion |
| `taxable`, `taxCode` | tax configuration | No per-variant tax fabrication; document gaps |
| `metafields` | `metadata.*` | Same policy as product metafields |

### Collections (`Collection` → `product collection` + `product category` where appropriate)

- Manual collections → Medusa collections (id, title, handle, products[] links, image URL + metadata source URL).
- Smart (automated) collections: import as collections with `metadata.shopify_rules` preserving the rule JSON + `metadata.shopify_rule_note: manual-curation-required`. Do not pretend rule parity; Medusa collections are manual/curated. Record every smart collection in the validation report.
- Collection image → collection image URL + metadata source. Collection SEO/description → metadata.

### Inventory (`InventoryItem/InventoryLevel/Location` → `inventory_item` / `inventory_level` / `stock_location`)

- `InventoryItem.id` → map; `sku` links to variant; `tracked` → `manage_inventory`; `countryCodeOfOrigin`, `harmonizedSystemCode` → corresponding fields/metadata.
- `InventoryLevel(locationId, quantities.available)` → `inventory_level(location_id → mapped stock_location, stocked_quantity = available)`. Never invent quantities. Seed dummy `1000000` levels must be cleaned before real import.
- `Location.id/name/address` → `stock_location` (one per Shopify location, name preserved, address mapped). The single `European Warehouse` seed location must not absorb all Shopify quantities silently — each Shopify location maps to its own Medusa location; consolidation only with explicit approval.

### Customers (`Customer` → `customer`) — Phase H only, after approval

- GID → map. `firstName/lastName/email/phone` → customer fields. Addresses → customer addresses (preserve all lines, city, province, zip, country, `is_default`). `acceptsMarketing` → marketing consent fields/metadata. `tags/note/metafields` → metadata.
- Passwords cannot be migrated. Document: customers use password-reset / OTP on the new platform. Never fabricate passwords or trigger invite/reset emails during migration.

### Orders (`Order` → `order`) — Phase H only, after approval, historical mechanism TBD

- Preserve: Shopify `id`/`name` (e.g. `#1001`) in metadata + map, `createdAt`, line items (variant GID → mapped variant, quantity, price, discounts), taxes, shipping lines, payment status, fulfillment status, refunds, `note`, addresses snapshot, timestamps, custom attributes.
- Use supported Medusa historical-order mechanisms only (to be confirmed against installed `2.23.1` order flows at Phase H design time). If exact state (e.g. fully refunded + fulfilled + edited) cannot be represented, store the closest representable state + full source JSON reference in metadata and document the delta. Never trigger payment capture, refund, fulfillment, or customer emails.
- Order-number sequencing: do not re-sequence live Medusa order numbering to match Shopify. Keep Shopify numbers in metadata.

### Discounts (`DiscountCodeNode/DiscountAutomaticNode` → `promotion`)

- Map code, title, usage limits, eligibility, buy-get rules where representable. Shopify-specific mechanics (e.g. Buy X Get Y variants, scripts) that lack promotion-rule parity go to `metadata.shopify_discount_json` + validation-report entry. No automatic activation of imported promotions without approval.

### Metafields / Metaobjects / Files / Pages / Blogs

- Every metafield: `namespace.key + type + value` → `metadata.shopify_{namespace}_{key}` unless a native field exists (see Tattoo section). Unknown types are stored as JSON strings, never dropped.
- Metaobjects → map + metadata/JSON; dedicated Tattoo-module entities only if justified by volume (decide after product import counts).
- Files (`GenericFile/MediaImage/Video/Model3d`) → file-module references; keep `shopify_file_url` + mime + alt. Plan local mirror (S3/R2 later).
- Pages/Blogs/Articles → CMS target (future module or metadata); preserve handle, body HTML, SEO, publish state. Theme/liquid presentation is out of scope.

## 3. INKHUB tattoo requirements (special handling)

Preserve every tattoo-specific signal even when no native Medusa field exists:

- Size, placement, customization options, artwork refs, product templates, custom metadata, special instructions, custom product relationships.
- Strategy: namespace all under `metadata` with stable prefixes (`tattoo_size`, `tattoo_placement`, `artwork_ref`, `product_template`, `custom_instructions`, etc.) plus `metadata.shopify_metafield_{namespace}_{key}` for the raw source. Propose the dedicated `modules/tattoo` entities only after the unmapped-metafield report shows repeated structures worth promoting to first-class models.
- Product relationships (e.g. bundles, size variants, design families): preserve as metadata ID lists referencing `shopify_sync_map` rows, never as hardcoded Medusa IDs.

## 4. Unmapped-field policy

- No silent drops. Every source field without a native target appears in the validation report with: Shopify path, type, sample count, proposed target (`metadata.*` vs future module), and action (`stored-as-metadata` / `deferred-to-tattoo-module` / `no-equivalent-documented`).
- The `SHOPIFY-IMPORT-PLAN.md` validation gate fails if any fetched field is neither mapped nor listed as unmapped.

## 5. What is documented as not reproducible

- Smart-collection rule evaluation, Shopify Scripts/checkout-level discount application, theme presentation, POS-specific behavior, and any live-checkout behavior. These are recorded as differences, not re-implemented in the migration module.
