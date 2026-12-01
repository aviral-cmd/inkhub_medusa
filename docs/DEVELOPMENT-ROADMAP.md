# INKHUB Development Roadmap

## Phase 1 — Local Medusa v2 setup ✅ DONE (2026-12-01, verified)

- [x] Environment inspected (Node 24.20.0, pnpm 10.11.1 installed, Git, Docker 29.7.2 daemon running)
- [x] Medusa **2.23.1** backend from official `dtc-starter` (`main`), backend-only
- [x] Postgres 15 + Redis 7 in Docker (`inkhub_postgres`, `inkhub_redis`, both healthy)
- [x] `.env` with generated secrets (gitignored); `.env.template` as canonical example
- [x] `pnpm install` clean (1224 packages); `redisUrl` wired into `medusa-config.ts`
- [x] `db:migrate` green — 189 migrations, links synced, search index + seeds loaded
- [x] Server live: `/health` → OK, `/app` → 200, Redis PONG
- [ ] **Human step:** create admin user in your own terminal (password must not enter logs):
  `cd apps/backend && pnpm exec medusa user -e you@inkhub.in -p <strong-password>`
- [ ] **Decision needed:** re-init git (repo currently carries the starter's cloned history).
  Recommended: `rm -rf .git && git init` + first INKHUB commit — confirm before running.

Exit criteria met: backend runs locally, PG connected (189-row ledger), Admin reachable,
env safe, setup reproducible from README.

## Phase 2 — Production foundation (in progress)

- [x] R1: explicit Redis modules (`event-bus-redis`, `locking-redis` default,
      `workflow-engine-redis`) + per-module env vars, verified independently
- [x] R3: runtime verification (keyspace proof, warnings gone, health + Admin OK)
- [ ] R2: caching module — deferred to Phase 3+ (needs FF + invalidation design)
- [ ] India commerce: add IN/INR region alongside Europe/EUR (approved); GST
      behavior documented, rates await CA confirmation (do NOT activate)
- [ ] RBAC tiered roles: document exact capabilities, then implement (no users yet)
- [ ] Backup/restore: manual procedure + 7-day local retention (no test restore
      against live DB without explicit approval)
- [ ] Seed cleanup: report produced, deletions await approval

## Phase 3 — INKHUB custom engines (design per ARCHITECTURE.md)

1. **Tattoo Engine** — `modules/tattoo` (configuration, size/placement, artwork refs),
   file provider local→S3/R2, customer upload routes, order-line metadata links.
2. **Offers Engine** — promotions + workflows for B1G2F, bundles, pack builder, campaigns.
3. **Customer Engine** — OTP auth provider, wishlist + saved-design modules, history links.
4. **Order Engine** — instruction fields, production-status workflow, tracking/cancel/refund flows.
5. **CMS** — banners, how-to-apply, collections content, editorial; admin UI routes.

Each engine: module + workflow + API route + admin widget + integration test, one at a time.

## Phase 4 — Integrations (per INTEGRATIONS.md)

Evaluate vendors in table order; GoKwik last (checkout parity gate). Adapters as providers,
never core forks.

## Phase 5 — Shopify migration (per SHOPIFY-MIGRATION.md)

Read-only connector → mapping layer → catalog → customers/history → discounts/content →
reconciliation → rehearsal → declared cutover. Shopify stays live throughout.

## Phase 6 — Storefront + launch

Next.js frontend against this backend (separate project), staging, cutover, DNS last.

## Standing rules (all phases)

Small verifiable stages; explain → execute → verify → report. No Shopify writes, no DNS/
checkout changes, no destructive commands without explicit approval. No paid services
without approval. Secrets never in Git/logs/transcripts.
