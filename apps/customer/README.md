# Phase 2: Customer PWA

Standalone Vite app. From the repository root:

```sh
pnpm --dir apps/customer install --frozen-lockfile
pnpm --dir apps/customer dev
```

Leave `VITE_API_URL` unset for demo authentication. To use real authentication, copy `.env.example` to `.env.local` inside `apps/customer` and allow the customer app's origin in the API's `CORS_ORIGINS`. The client keeps the Bearer token in session storage; restaurant data, ordering, tracking, and history are local simulations in both modes. Demo phone numbers do not initiate calls, and no payments are collected.

For an installable production preview with an offline fallback:

```sh
pnpm --dir apps/customer build
pnpm --dir apps/customer preview
```
