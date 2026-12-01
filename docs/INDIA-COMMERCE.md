# INKHUB India Commerce (READ-ONLY AUDIT — NO RATES CONFIGURED)

> GST rates are NOT configured. No tax rate is active. Nothing here invents rates.

## Current backend state (verified 2026-12-01, read-only queries)

| Area | Current demo state |
| --- | --- |
| Regions | 1: `Europe`, currency `eur`, `automatic_taxes = true` |
| Region countries | 250 rows (effectively worldwide) attached to Europe |
| Store currencies | `eur` (default) + `usd`; 128 ISO currencies available |
| Tax regions | 7 EU rows (`gb,de,dk,se,fr,es,it`), provider `tp_system` |
| Tax rates / rules | **0 rows / 0 rows — no tax is calculated today** |
| Shipping | 1 profile, 1 set, 1 stock location (+address), 1 service zone, 7 geo zones, **2 shipping options** |
| Inventory | 20 items / 20 levels at the single demo stock location |
| Products | 4 demo products, 20 variants, 10 images, 4 categories |
| Price preferences | 3 rows (`amount`, `currency_code`-style prefs present) |

## Effective tax behavior today

With `tax_rate` empty, Medusa computes **₹0 / €0 tax** on carts regardless of
`automatic_taxes=true`. The `tp_system` provider has no rates to apply. This is
safe (no fake tax) but must be resolved before any real order flow.

## Shopify tax posture

Not discoverable from local sources: no GST/inclusive-pricing configuration found
in `inkhub-cms` (`app/`, `lib/`) or `inkhub_ui_dev`, and Shopify itself is
off-limits for inspection. Requires merchant confirmation (see decisions).

## Decisions required (from approval brief)

1. **GST inclusive vs exclusive** — merchant to confirm how INKHUB prices are listed.
2. **CA-approved rates** — HSN-mapped GST slabs come from the CA/tax advisor only.
   Only then: create INR tax regions + `tax_rate` rows and flip calculation on.
3. **Region strategy (APPROVED)** — add `India` region (`currency_code: inr`,
   `countries: [in]`) **alongside** Europe. Demo seed untouched until Task 5 approval.

## Implementation plan (region add — pending execution)

- Create region via Admin API or `createRegionsWorkflow` in a `medusa exec`
  script (mutations go through workflows, never raw service calls from routes).
- Attach `in` country, set INR price preferences, add INR store currency
  (keep `eur` default until cutover decision).
- Add INR prices to products, an India service zone + shipping options, and a
  domestic stock location later with fulfillment (Tasks 3–4 of roadmap).
- Verify: region visible in Admin, cart in INR prices with zero tax lines.

## Display notes

- `₹` is presentation-layer (future storefront); the backend stores
  `currency_code: inr` and amounts as-is (Medusa stores prices as-is, never in
  paise — do not multiply/divide by 100).
- `data-price-format` rule from the backend skill applies to all future pricing work.
