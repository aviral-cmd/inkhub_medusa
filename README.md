# INKHUB — Medusa v2 Backend

Independent commerce backend for INKHUB (https://www.inkhub.in/), migrating off Shopify.
**Backend only in this phase — no storefront, no Shopify connection.** The live Shopify store is untouched.

- Medusa: **2.23.1** (latest stable, Dec 2026) · TypeScript · Node `>=22.23.4` (verified on 24.20.0)
- Package manager: **pnpm 10.11.1** (pinned by `package.json`, do not introduce another lockfile)
- PostgreSQL **15** + Redis **7** via Docker; Medusa runs **natively** on the host
- Backend: http://localhost:9000 · Admin: http://localhost:9000/app · Health: http://localhost:9000/health

## Prerequisites

| Tool | Verified version | Notes |
| --- | --- | --- |
| Node.js | 24.20.0 | Must satisfy `engines: >=22.23.4`, stay `<25` |
| pnpm | 10.11.1 | `npm install -g pnpm@10.11.1` |
| Git | 2.55+ | |
| Docker + Compose | 29.7.2 / v5.5.1 | Docker Desktop **daemon must be running** |

## Reproducible setup (new machine)

```bash
# 1. Start Docker Desktop, then clone and enter the project
git clone <inkhub-medusa-remote-url> inkhub-medusa
cd inkhub-medusa

# 2. Start infrastructure (Postgres :5432, Redis :6379)
docker compose up -d --wait

# 3. Install backend dependencies (backend-only workspace)
pnpm install

# 4. Create apps/backend/.env from the template with FRESH secrets.
#    Copy apps/backend/.env.template -> apps/backend/.env, then generate
#    each secret locally (never reuse, never commit):
node -e 'const {randomBytes}=require("node:crypto");console.log(randomBytes(32).toString("hex"))'
#    Paste one output into JWT_SECRET, one into COOKIE_SECRET,
#    one into AUTH_MFA_ENCRYPTION_KEY. Set:
#    DATABASE_URL=postgres://postgres:postgres@localhost:5432/inkhub_medusa
#    REDIS_URL is the shared default; the three infrastructure modules below
#    use their own vars (same local value; split per environment in production):
#    EVENTS_REDIS_URL=redis://localhost:6379
#    LOCKING_REDIS_URL=redis://localhost:6379
#    WE_REDIS_URL=redis://localhost:6379

# 5. Migrate + seed (creates all tables, links, search index, demo data)
cd apps/backend
pnpm exec medusa db:migrate

# 6. Start the backend
pnpm run dev
# or from repo root: pnpm run backend:dev

# 7. Create YOUR admin user (run in your own terminal so the
#    password never lands in a log or chat transcript):
pnpm exec medusa user -e you@inkhub.in -p <choose-a-strong-password>
```

Open http://localhost:9000/app and log in. Verify with `Invoke-RestMethod http://localhost:9000/health` → `OK`.

## Daily commands

```bash
docker compose up -d          # infra on (data persists in inkhub_postgres_data)
docker compose down           # infra off (keeps data)

pnpm run backend:dev          # backend :9000 + admin /app (from repo root)
cd apps/backend && pnpm run lint
cd apps/backend && pnpm exec medusa db:migrate        # migrations + seeds
cd apps/backend && pnpm exec medusa db:generate <mod> # new migration for custom module <mod>
cd apps/backend && pnpm exec medusa exec ./src/scripts/<script>.ts
```

## Conventions (enforced)

- Read `AGENTS.md` (repo root) before changing anything; nearest `AGENTS.md` wins.
- Backend routing is file-based: `apps/backend/src/api/{store,admin}/<path>/route.ts`. Business logic goes in `src/workflows/`, executed via `@medusajs/medusa/core-flows` — never raw service calls from routes.
- Custom data models live in `src/modules/<name>/`; after editing a model run `db:generate <name>`. Never rewrite a migration that already ran — add a new one.
- Secrets: `.env` is gitignored (`**/.env`). The canonical example file is `apps/backend/.env.template` (Medusa convention — there is intentionally no separate `.env.example`, to avoid two drifting sources). Never print or commit secret values.
- No semicolons, double quotes, 2-space indent, kebab-case files (see root `AGENTS.md`).

## Docs

- `docs/ARCHITECTURE.md` — system overview + architecture decisions (ADRs)
- `docs/DATABASE.md` — data layer, migrations, backup, custom-module workflow
- `docs/SHOPIFY-MIGRATION.md` — future read-only migration plan (not started)
- `docs/INTEGRATIONS.md` — current Shopify vendors → evaluation plan
- `docs/DEVELOPMENT-ROADMAP.md` — phases, status, exit criteria
- `docs/INDIA-COMMERCE.md` — India/INR state, GST posture, region plan
- `docs/BACKUP-RESTORE.md` — Postgres backup + isolated test-restore procedure
- `docs/SECURITY.md` — secrets posture, RBAC license gate, tiered-role proposal

## What this is NOT (yet)

No Next.js storefront (`apps/storefront` was removed per the backend-first decision — restore with `git` history or re-clone if needed). No Shopify connection. No production deployment. Local credentials (`postgres/postgres`) are dev-only.
