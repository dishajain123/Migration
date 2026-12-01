---
name: api-integration-readiness
description: Keep services swappable between mock and real HTTP backends and keep contracts mirrorable (FastAPI/Pydantic). Use when adding a service method, a shared type or a gateway route.
---
- One interface per agent in `services/types.ts`; mock in `services/mock/*`, http in `services/http.ts`; `ApiResult<T> = { data, meta: { simulated, provider?, model?, requestId, latencyMs }, error? }`.
- Shared types in `src/types/*` stay JSON-serialisable (no Dates, Maps, classes) so they map 1:1 to Pydantic; project types in `types/project.ts` are shared with `server/`.
- Gateway routes: flat, user-keyed, `GatewayError` codes (see `GatewayErrorCode`); document new routes in `docs/API_CONTRACTS.md`/`AI_GATEWAY.md`.
- Support cancellation (`AbortSignal`) and streaming-ready signatures for AI calls; no provider-specific code in the UI.
