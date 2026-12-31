# ODA — Phase 1

ODA (Online Delivery Agency) is a campus food ordering and delivery platform for Arusha, Tanzania. Phase 1 provides the API foundation, PostgreSQL schema, authentication, RBAC middleware, and development fixtures. There is no frontend, ordering workflow, payment integration, referral commission calculation, or refresh-token endpoint.

## Run from a clean clone

Requirements: Node.js 20+, pnpm 10.34.3, Docker Engine with the Compose plugin (or a local PostgreSQL 16 instance). The sample Compose service binds the database to loopback only.

```sh
cp .env.example .env
```

Edit `.env` before proceeding: choose a local `POSTGRES_PASSWORD` and set the same value in `DATABASE_URL` (URL-encoded if needed). Set `JWT_SECRET` to at least 32 random characters, and choose a development-only `SEED_DEFAULT_PASSWORD` that includes a letter and digit and is at least 8 characters long. Never share or reuse seed or JWT credentials. If running without Docker, create the local PostgreSQL database and point `DATABASE_URL` at it.

```sh
pnpm install --frozen-lockfile
pnpm db:up                    # waits for PostgreSQL; skip only if using a local instance
pnpm db:migrate               # deploys migrations and generates Prisma Client
pnpm db:seed
pnpm typecheck && pnpm lint && pnpm build
pnpm test
pnpm --filter @oda/api start   # runs compiled API at http://localhost:3000 by default
```

Use `pnpm dev` for API watch mode. `pnpm db:down` stops Compose without deleting its data. `pnpm db:reset` is **destructive**: it prompts to clear the configured development database schema, reapplies migrations, and does not seed automatically. Use `pnpm db:seed` afterward. Do not aim development commands at production. Root `.env` is resolved relative to the app, not the caller's directory; already-exported environment variables take precedence.

Tests use real PostgreSQL. They create and drop a randomly named schema in the database referenced by `TEST_DATABASE_URL`, falling back to the one referenced by `DATABASE_URL`. The test DB role must be allowed to create schemas. Use a dedicated disposable database in CI; never point tests at production.

## Package manager (pnpm via Corepack)

The root `packageManager` is `pnpm@10.34.3` (a published release). Activate exactly that version:

```sh
corepack enable
corepack prepare pnpm@10.34.3 --activate
pnpm --version   # 10.34.3
```

If you see `ERR_PNPM_BAD_PM_VERSION`, your shell's pnpm differs from `packageManager`; run the `corepack prepare` line above (or call `corepack pnpm ...`). On Vercel set `ENABLE_EXPERIMENTAL_COREPACK=1` so the pinned version is used.

## Phase 1 API

| Method | Path | Input or behavior |
| --- | --- | --- |
| GET | `/api/health` | Returns status, DB state, uptime in seconds, and an ISO timestamp. If the DB query fails, returns 503 with the down snapshot in `error.details[0]`. |
| POST | `/api/auth/register` | JSON: `fullName`, `phone`, `password`, optional `email` and `referralCode`. `role` is rejected. |
| POST | `/api/auth/login` | JSON: `identifier` (Tanzanian phone or email) and `password`. |
| GET | `/api/auth/me` | `Authorization: Bearer <accessToken>`; reads the current user from the database. |

Registration and login return `{ "success": true, "data": { "user": {...}, "accessToken": "..." } }`. Errors use `{ "success": false, "error": { "code": "...", "message": "...", "details": [] } }`. Login failures are indistinguishable for an unknown identifier and a wrong password; a correct password on an inactive account returns 403. Pass `TRUST_PROXY=0` for direct connections. If deployed behind a proxy, set it only to the known hop count and ensure the edge sanitizes forwarding headers. Auth rate limits use local memory, so a multi-instance deployment needs a shared rate-limit store.

The illustrative phone numbers below are local fixtures, not contact numbers. All accounts use your own development seed password on first insertion. Re-seeding preserves existing passwords and editable records.

| Role | Phone | Email |
| --- | --- | --- |
| SUPER_ADMIN | +255700000001 | superadmin@oda.example |
| ADMIN | +255700000002 | admin@oda.example |
| VENDOR | +255700000003 | vendor@oda.example |
| DELIVERY_AGENT | +255700000004 | delivery@oda.example |
| REFERRAL_AGENT | +255700000005 | referral@oda.example |
| CUSTOMER | +255700000006 | customer@oda.example |

The approved development referral code is `ASHA25`. To verify an attribution without exposing account credentials, run the following after registering with that code (replace the example address with the account's email):

```sh
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT p.code, count(*) AS attribution_count
FROM referral_attributions a
JOIN referral_profiles p ON p.id = a.referral_profile_id
JOIN users u ON u.id = a.referred_user_id
WHERE u.email = 'smoke-referral@oda.example'
GROUP BY p.code;
SQL
```

## Invariants for later phases

- `@oda/shared` exports the Zod schemas, inferred enums, typed responses and order-status transitions. Its built ESM/CJS artifacts are the only package entry points; root commands build them first.
- Public registration always creates a customer. Attribution is only exposed at registration; the new user and attribution are committed together. The registration service checks prospective self-referrals, and PostgreSQL also rejects attribution inserts or updates where the profile owner equals the referred user. Profile ownership is immutable, and the trigger locks the referenced profile row while checking it. A unique index prevents a second attribution for the same user.
- PostgreSQL atomically allocates order refs through `nextval('order_ref_seq')`, beginning at `ODA-1001`. Allocation is increasing, not gapless, and request completion order can differ from allocation order.
- Money is stored as integer TZS; the only monetary-adjacent decimal is the commission percentage. PostgreSQL checks order totals and positive item quantities. When order endpoints are introduced, **every** state transition must write `OrderStatusHistory` in the same transaction.
- Phase 2 can add the customer PWA and role-based dashboard, vendor/menu discovery, and transactional order creation and status history. Payment, messaging, and commission workflows remain unimplemented.
# ODA_Online-delivery-agent


## Deployment

> Never run migrations, seeds or scripts against a database you did not intend to change. Never commit `.env` files or real credentials; set them in the host dashboard.

### API on Render (`apps/api`, Web Service)

| Setting | Value |
| --- | --- |
| Root directory | repository root |
| Build command | `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @oda/shared build && pnpm --filter @oda/api db:generate && pnpm --filter @oda/api build` |
| Pre-deploy command | `pnpm --filter @oda/api exec prisma migrate deploy` |
| Start command | `pnpm --filter @oda/api start` |
| Health check path | `/api/health` |

Required environment variables: `DATABASE_URL`, `NODE_ENV=production`, `JWT_SECRET` (>= 32 chars), `PIN_PEPPER` (>= 32 chars), `CORS_ORIGINS` (the two Vercel origins, comma-separated, no trailing slash), `TRUST_PROXY=1` (Render puts one proxy in front of the service; without it every client shares the proxy IP for rate limiting), `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and for images `STORAGE_PROVIDER=cloudinary` with `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (Render's disk is ephemeral, so the `local` provider must not be used in production). Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PIN_RESET_PAYOUT_HOLD_HOURS`, `BCRYPT_ROUNDS`, `LOG_LEVEL`.

The seed script refuses to run when `NODE_ENV=production`. Create the first super admin once, from your machine or a Render shell, with strong credentials supplied through env vars or the interactive prompt:

```sh
SUPER_ADMIN_PHONE=+2557XXXXXXXX SUPER_ADMIN_EMAIL=you@example.com pnpm --filter @oda/api admin:create
```

Passwords shorter than 12 characters or matching common dev passwords are rejected.

### Frontends on Vercel (`apps/customer`, `apps/management`)

Create one Vercel project per app and keep "Include source files outside of the Root Directory" enabled.

| Setting | Customer | Management |
| --- | --- | --- |
| Root directory | `apps/customer` | `apps/management` |
| Framework preset | Vite | Vite |
| Install command | `corepack enable && cd ../.. && pnpm install --frozen-lockfile` | same |
| Build command | `pnpm build` | `pnpm build` |
| Output directory | `dist` | `dist` |

Environment variables: `ENABLE_EXPERIMENTAL_COREPACK=1` (use the pinned pnpm), `VITE_API_URL` (public Render API URL, e.g. `https://oda-api.onrender.com`, no trailing slash). Customer also: `VITE_GOOGLE_CLIENT_ID`. Management also: `VITE_PARTNER_WHATSAPP`.

Neither frontend imports `@oda/shared`; building it (`pnpm --filter @oda/shared build`) is only required for the API and for root `pnpm typecheck`/`pnpm build`. Each app ships a `vercel.json` that rewrites `/(.*)` to `/index.html`, so refreshing a nested route such as `/oda/ODA-1001` never returns 404 (static assets are still served first).
