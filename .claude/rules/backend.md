---
description: Gateway server conventions.
paths:
  - "server/**"
---
# Backend (gateway)

- Node http server (`server/src/app.ts`), `GatewayError(code, message, status)` for every failure; validate bodies in `schemas/requests.ts` or the store's `parse*`; cap body sizes; never log message text, SQL, schema names or keys.
- Caller identity is `resolveUser` (demo header). All data is keyed by user id; projects are per user (`server/.data/projects/<user>/<id>.json`, git-ignored). Decisions are additionally scoped by `X-Project`.
- Stores are classes with `file = null` for in-memory tests; write atomically (tmp + rename). Uploaded content is stored, never executed or interpreted server-side.
- Add routes inside `createApp`; keep the route table flat and documented in `docs/AI_GATEWAY.md` / `docs/API_CONTRACTS.md` when it changes.
