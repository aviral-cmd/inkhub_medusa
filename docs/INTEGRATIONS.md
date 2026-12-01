# INKHUB Integrations Plan (EVALUATION — NOT IMPLEMENTED)

> Do not assume any Shopify app has a compatible Medusa integration. Each vendor below
> must be evaluated on: current function → headless/API availability → Medusa fit →
> adapter vs rebuild vs vendor confirmation. GoKwik checkout stays live until a
> replacement checkout is fully tested.

## Evaluation template (fill per vendor before building)

- Current function used by INKHUB:
- Headless/API available? (docs link, auth mode, webhooks?)
- Medusa fit: native provider / custom module / workflow + API route / admin widget?
- Data residency & PII notes:
- Decision: KEEP via adapter / REBUILD in Medusa / VENDOR-CONFIRM required / DROP

## Vendors to evaluate

| Vendor | Current function | Integration path (TBD) |
| --- | --- | --- |
| GoKwik | Checkout (KwikCheckout), RTO/COD intelligence | KEEP live; replacement checkout must reach parity first. Needs headless/API confirmation from vendor |
| KwikPass | Login/passkeys, checkout identity | Evaluate OTP/passkey APIs vs Medusa `auth` + custom OTP provider for Customer Engine |
| Interakt | WhatsApp/SMS notifications, marketing | Evaluate API; alternative is Medusa `notification` module + custom provider |
| FShip | Shipping, tracking, COD reconciliation | Evaluate API; likely custom fulfillment provider + tracking subscriber (Order Engine) |
| Judge.me | Reviews/ratings | Evaluate API; likely custom module or review provider + storefront widgets later |
| Algolia | Search | Evaluate vs Medusa search module; likely custom search provider or rebuilt index |
| Microsoft Clarity | Session analytics | Frontend concern (future storefront), no backend work expected |
| Google Analytics | Analytics | Same as Clarity; server-side events via subscribers if needed |
| Meta Pixel | Ads attribution | Same; Conversions API via order subscribers is a later option |
| Uploadly | Customer artwork uploads | Directly overlaps Tattoo Engine uploads; evaluate API vs rebuilding on Medusa file module (local → S3/R2) |
| Custom INKHUB Shopify apps | Bespoke logic | Inventory feature-by-feature; each becomes a module/workflow or is retired |

## Generic technical notes

- Payment/shipping providers plug into Medusa as **providers**; notification-style
  vendors as **notification providers**; auth-style vendors as **auth providers**.
- Webhooks from vendors land on `src/api/hooks/*` routes with signature verification
  and idempotency keys — never trust-and-write.
- Secrets/keys per environment, never in Git; provider choice must not fork core.
