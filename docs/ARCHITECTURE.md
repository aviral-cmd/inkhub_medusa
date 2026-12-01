# INKHUB Architecture (Medusa v2 Backend)

Status: Phase 2 (R1 done) — explicit Redis modules registered and independently
verified (`/health` OK, `medusa_lock:`/`bull:`/`events-queue` keys proven, old
warnings gone). Medusa **2.23.1** · Node 24.20.0 · pnpm 10.11.1 · Postgres 15 · Redis 7.

## System overview

```text
                    +------------------- local dev machine -------------------+
                    |                                                         |
  Browser -------> | Medusa backend (native, pnpm run dev, :9000)            |
  /app (Admin)      |  REST: /store /admin /auth  (+ Vite admin dev overlay)  |
                    |        |                     |                          |
                    |   MikroORM              Redis-backed                   |
                    |        |            workflow engine                     |
                    |        v                     v                          |
                    |  inkhub_postgres      inkhub_redis                      |
                    |  (Docker :5432)       (Docker :6379)                    |
                    |   DB: inkhub_medusa                                     |
                    +---------------------------------------------------------+
  Shopify (live, untouched)   Future Next.js storefront   S3/R2 (later phase)
```

Medusa core owns products, variants, collections, categories, inventory, customers,
carts, orders, payments, promotions, regions, tax, fulfillment, auth, and RBAC.
INKHUB-specific commerce lives in **custom modules + workflows + links** (see roadmap),
so vendor integrations stay replaceable behind module/provider boundaries.

## Repository layout

```text
inkhub-medusa/
  docker-compose.yml          # infra ONLY: postgres + redis (app runs natively)
  pnpm-workspace.yaml        # apps/** glob (storefront removed -> backend only)
  turbo.json
  apps/backend/
    medusa-config.ts          # DB/Redis/CORS/secrets all from env, no hardcoding
    .env                      # gitignored, machine-local, generated secrets
    .env.template             # canonical example file (no real secrets)
    src/
      api/                    # file-based routes (store/admin) + middlewares.ts
      workflows/              # business logic (compose steps, reuse core-flows)
      modules/                # custom modules: service + models + migrations
      links/                  # associations between modules
      subscribers/ jobs/      # events + scheduled tasks
      scripts/                # medusa exec one-offs (e.g. seed-demo-products.ts)
      search/                 # product search index definition
      admin/                  # dashboard widgets/routes/i18n
      migration-scripts/      # data seeds (initial-data-seed, region policies)
```

## Architecture decisions (ADRs)

### ADR-001 — Docker for infra, native app (chosen over full-Docker)
Why: fastest file-watch/reload on Windows, simplest VS Code debugging, matches the
approved setup choice. The app container path from Medusa docs is kept as a fallback.
Consequence: developers must run `docker compose up -d` before `pnpm run backend:dev`.

### ADR-002 — pnpm 10.11.1, single lockfile
Why: repo-pinned `packageManager` field + `pnpm-lock.yaml`; starter `AGENTS.md`
forbids a second lockfile. Installed globally via npm; repo files untouched by npm.

### ADR-003 — Backend-only workspace
Why: brief mandates backend-first; no storefront consumers exist yet. `apps/storefront`
deleted (exactly what `create-medusa-app` does on a "no" answer); restorable from VCS.
Root scripts `dev/build/start/lint/test` + `backend:*` remain; `storefront:dev` removed.

### ADR-004 — Secrets discipline
Why: brief rules 7–9. `.env` generated locally with `randomBytes(32)` hex per secret,
verified by length only, never printed. `.env.template` is the single example source.
Admin passwords are created by the human in their own terminal, never in transcripts.

### ADR-005 — Local naming/ports
`inkhub_*` container/volume/network names (no clash with sibling projects),
DB `inkhub_medusa`, host ports 5432/6379/9000 (verified free). Local `postgres/postgres`
credentials are dev-only by design.

### ADR-006 — Manual starter clone instead of interactive scaffolder
Why: `create-medusa-app` hard-blocks on TTY prompts (project name, storefront confirm)
with no `CI`/flag bypass, and refuses existing directories. Cloned the identical
source it clones (`dtc-starter`, `main`, `--depth 1`), applied its documented "no
storefront" behavior, and followed Medusa docs for the rest. Reproducible via README.

### ADR-007 — Explicit Redis infrastructure modules (R1, verified 2026-12-01)
Why: `projectConfig.redisUrl` alone does NOT wire the event bus, locking, cache,
or workflow engine on self-hosted Medusa — each defaults to in-process variants
(see their `AGENTS.md`). Registered explicitly, no new packages needed (all ship
as `@medusajs/medusa` dependencies):
- `event-bus-redis` (`EVENTS_REDIS_URL`) — replaces `event-bus-local`.
- `locking` + `locking-redis` provider (`is_default: true`, `LOCKING_REDIS_URL`).
- `workflow-engine-redis` (`WE_REDIS_URL`, nested under `options.redis`).
Local dev shares one Redis (`redis://localhost:6379`); per-module env vars let
production split them without code changes. Verified independently: service
classes (`RedisEventBusService`), connection log lines, and Redis keyspace
(`medusa_lock:`, `bull:medusa-workflows:*`, `events-queue`, `sess:`). The
`lp_locking-redis` container-probe key name from third-party docs was wrong —
the `medusa_lock:` key written via the *default* provider path is the proof.
Caching module deferred (needs `MEDUSA_FF_CACHING` + invalidation design).

## Extension points for INKHUB engines

| Future engine | Medusa home |
| --- | --- |
| Tattoo Engine (config, size/placement, artwork refs, uploads) | custom `modules/tattoo` + file provider (local now → S3/R2) + order line metadata via `links/` |
| Offers Engine (B1G2F, bundles, pack builder) | `promotion` module + custom workflows + cart links |
| Customer Engine (OTP login, wishlist, saved designs) | `auth` + custom OTP provider, `customer` links, wishlist module |
| Order Engine (instructions, production status, refunds) | `order` workflows/subscribers + admin widgets |
| CMS (banners, how-to-apply, editorial) | custom CMS module or linked content models + admin UI routes |

All engines integrate through modules/workflows/links — never forks of core.
