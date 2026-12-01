# INKHUB Security Posture & Admin Roles

## Current posture (verified)

- Secrets live only in `apps/backend/.env` (gitignored — verified via `git check-ignore`).
  `.env.template` is the single example source; secret values never appear in logs,
  docs, or transcripts. Admin passwords are created by the human in their own terminal.
- JWT/cookie/MFA secrets are unique `randomBytes(32)` hex per install.
- DB credentials (`postgres/postgres`) and Redis (no auth) are **local-dev-only**;
  production uses managed services + a secrets manager.
- `STORE_CORS`/`ADMIN_CORS`/`AUTH_CORS` still include the starter default
  `https://docs.medusajs.com` — review and tighten before any staging deploy.
- 1 admin user exists (owner-created). 0 invites pending. 0 role assignments.

## RBAC — license gate (verified against installed v2.23.1 sources)

- RBAC (`@medusajs/medusa/rbac`: roles, `resource:operation` policies, assignments)
  is **opt-in for self-hosted AND license-gated**: the module loader throws
  `LICENSE_CHECK_ERROR` unless `MEDUSA_LICENSE_KEY` verifies a license covering
  the `rbac` feature (`@medusajs/utils` license check; `LICENSED_MODULES` map).
- Our config does not register it → **RBAC is currently not installed**:
  no `rbac_*` tables, `user_rbac_role`/`invite_rbac_role` empty, `authorize`
  middleware and `/rbac/*` routes are no-ops. The Admin runs in legacy mode
  (signed-in users have full access).
- Consequence: **tiered roles (Operations/Order/Product/Support) cannot be
  enforced until the license question is resolved.** Options:
  1. Obtain a Medusa license covering `rbac` (contact support@medusajs.com —
     commercial decision, needs your approval), then register the module and
     model the five roles with `buildPolicies` + `createRbacPoliciesWorkflow`.
  2. Stay on legacy open-admin short-term (documented risk, small team only).
  3. Custom route-level gating later — weaker than RBAC, not recommended as a substitute.

Decision (2026-12-01, approved): **defer RBAC licensing**. Retain the single owner
admin, create no staff users, implement no custom workarounds, keep Admin access
restricted to local development. Revisit when staging/production planning begins.

## Proposed tiered model (implements only after the license decision)

| Role | Intended scope (maps to core policy resources) |
| --- | --- |
| Super Admin | `*:*` (undeletable, last-holder protected) |
| Operations Manager | Orders + fulfillment + inventory + customers (read), promotions (read) |
| Order Manager | Orders/returns/exchanges/draft orders (full), customers (read) |
| Product Manager | Products, collections, categories, pricing, inventory levels |
| Support Staff | Orders/customers (read + comment/refund-request), no settings/users/billing |

Exact `resource:operation` matrices will be documented per role before any
assignment. No users are created for these roles until then. MFA enablement for
all admins is recommended alongside (MFA tables already exist).

## Standing rules

- No shared admin accounts; least privilege once RBAC is available.
- Rotate `JWT_SECRET`/`COOKIE_SECRET` if ever exposed; rotate on staff changes.
- Until RBAC lands: every admin is effectively Super Admin — keep the set tiny.
