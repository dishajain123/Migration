# Architecture

```
uploads ──(services/projectFiles: decode, hash, analyzeFile)──> gateway projects store (originals, per user/project)
  └─ loadActiveProject() ─> domain/ingest/model.ts buildProjectModel ─┐
sample: public/data/*.csv ─> domain/parse.ts ─────────────────────────┴─> WorkbookModel ─> getWorkbook()
types → domain (pure) → services (interface | mock | http) → stores (Zustand) → features → components
```
- **One seam**: every agent reads `getWorkbook()` (metadata) and `getProcSources()` (SQL) of the ACTIVE project. Profiles (`profileId`) choose the loader; the sample profile also enables its own engines.
- **Roles**: `SystemKind` `'CrisMac'` = source role, `'TRAQ'` = target role (legacy keys); labels come from the project.
- **Projects**: `server/src/projects/projectStore.ts` (routes `/gateway/projects…` in `app.ts`), `src/types/project.ts`, `stores/projectStore.ts`, `features/projects/*`. Switching project reloads; stores are scoped by `services/activeProject.ts`.
- **Agents**: A1 `services/mock/dataModel.ts`; A2 `domain/lineageFlow.ts`; A3 `domain/sqlParse.ts`; A4 `domain/mappingEngine.ts` + `stores/reviewStore.ts`; A5 generic `domain/projectConversion.ts` (+ sample `domain/ruleConversion/`).
- **AI**: `services.ai`, `services.jobs`, `services.assistant` use the consent-guarded gateway client; prompts in `domain/aiPrompts.ts` / `server/src/chatbot/prompt.ts`; knowledge in `domain/knowledge.ts`.
- **Envelope**: `ApiResult<T>` with `meta.simulated`; UI badges deterministic / AI / Simulated.
- **Shell**: collapsible, resizable sidebar; project name in the header; chat widget on every screen.
- Future: FastAPI routers mirroring `services/types.ts`; Pydantic models mirroring `src/types`.
