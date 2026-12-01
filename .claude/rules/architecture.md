---
description: Layering, module responsibilities and coding standards. Always relevant.
---
# Architecture and coding standards

- Layers only point downward: types → domain → services → stores → features → components. `domain/` is pure (no fetch, no React, no storage). Components call services through hooks (`useAsync`) and render; derivations live in domain/selectors.
- Each agent has one interface in `src/services/types.ts`, a mock implementation (`services/mock/*`, async, `ApiResult<T>`) and an http one; `services/index.ts` picks by `VITE_USE_MOCKS`. AI features go through `services.ai`/`assistant`, which wrap the gateway with `withProjectConsent`.
- One authoritative store per concern: mappings = Agent 4 (`reviewStore`: manual mappings + approved suggestions); generic rule outputs = `projectRuleStore`; project files = gateway. Never create a second mapping list.
- Derived state is recomputed from its inputs (model, mappings, outputs); do not cache validation results. Project data changes call `invalidateProjectData()`; caches register with `onProjectDataInvalidated`.
- Names of systems are data: use `useActiveProject()`; in pure code pass names as parameters (see `knowledge.ts` `N`, `aiPrompts.ts` `setPromptSystems`).
- Strict TypeScript, no `any`, named exports, small components, no dead code, comments only for non-obvious intent. Prefer extending an existing module to adding an abstraction.
- Record an architectural decision in `docs/DECISIONS.md` (one line) only when it changes a boundary; update `docs/ARCHITECTURE.md` only for module-responsibility changes.
