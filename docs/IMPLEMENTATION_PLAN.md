# Implementation status

Generic migration workspace: projects → upload → normalised metadata → five agents → validated export. The CrisMAC → TRAQ migration is the bundled sample profile. Earlier phase-by-phase history is in git.

## Implemented
- **Projects** (gateway `server/src/projects`, UI `src/features/projects`): create/edit/delete, source & target names and technologies, objectives, target syntax notes, AI-context consent. Per-user, per-project JSON storage in `server/.data/projects` (originals kept). Active project in `localStorage`; switching reloads the app. Browser stores use `scopedKey`; decisions use `X-Project`.
- **New Project wizard** (`features/projects/NewProjectPage.tsx`): details → source system + data model (required) → target system + data model (required) → optional target syntax (files and/or manual notes). Files are read, validated and previewed in the browser (`StagedUpload`, `FilePreviewDialog`), duplicates refused across sections, and saved with the project on Create (`createWithFiles`). Create is blocked until both sides define ≥1 table.
- **Ingestion** (`src/domain/ingest/`): one `extractSchema` for SQL DDL (CREATE TABLE, PK, FK, ALTER … ADD), CSV/Excel table lists (with PK/nullable/references columns), JSON schema and XML/XSD; mapping and rule lists (header inference + manual column configuration); Excel read by a built-in reader (each sheet = a CSV file); TXT/MD/YAML as context; PDF stored only. Categories (incl. `target-syntax`), duplicate detection, replace, delete, reprocess, preview.
- **Target syntax**: manual notes + uploaded files feed `buildConversionInput` (top excerpts, `Functions:` list or JSON `functions` → allowed-function check) and the chatbot (`syntax/…` chunks). Without syntax the prompt says so, unsupported operations stay unresolved and functions are "unverified".
- **Mapping without a mapping file**: for uploaded projects Agent 4 compares every source column (`source-schema` pool) with unfed target columns using names, types, declared PK/FK agreement and table-name resemblance; suggestions stay Simulated until approved.
- **Normalised model**: `buildProjectModel` → `WorkbookModel` (+ `primaryKey`, `foreignKeys`, `rules`, `gaps`) read by all agents through `getWorkbook()`.
- **Agents**: A1–A4 run on the active project's model (labels from project names); A3 parses uploaded SQL; A5 generic conversion (`domain/projectConversion.ts`): verbatim source logic, mapping-resolved columns, AI drafts validated against the target model, review/approve, validated export (blocked on errors) and review report, layout from an uploaded output template.
- **AI**: consent guard (`withProjectConsent`), project-named prompts, retrieved-excerpt context, structured validated output; chatbot knowledge built per project (sample keeps docs/platform guide).
- **Harness**: `CLAUDE.md`, `.claude/rules`, skills, two review agents, `settings.json`.

## Not verified in this environment
The shell was blocked, so `npm run typecheck`, `npm test`, `npm run build` and the app were NOT run; editor diagnostics do not report errors in this setup. First run: `npm install`, `npm run typecheck`, `npm test`, `npm run dev:all`, then sample project smoke test, then a generic project (DDL source + DDL target + mapping CSV + a SQL procedure).

## Known limitations
- `SystemKind` keys remain `'CrisMac'`/`'TRAQ'` as internal source/target roles; display names are dynamic. Some sample-profile screens (Rule conversion sample tabs, dd migration, Missing columns) still contain CrisMAC/TRAQ wording and are only shown for the sample.
- Mapping screen copy still says "workbook" in places; chunk texts say "Not provided in workbook".
- PDF is not parsed. XML is read only for table/column shapes (`<table><column/>` or XSD); YAML is context. Unique/check constraints, defaults and views are not read. Excel dates arrive as serial numbers.
- Agent 4 suggestion quality for uploaded projects rests on name/type/key heuristics (acceptance threshold 0.35); semantic similarity needs the optional embeddings. Mappings from a mapping file always outrank suggestions.
- SQL parser targets T-SQL-style syntax; SQL↔metadata linking is name based (case handling follows the existing matchers).
- Generic conversion has no deterministic translation engine: expressions come from the AI or the user and are validated structurally (columns, brackets, parameters, functions only when the project lists them). Function/date semantics need a profile adapter.
- Gateway KB holds the last synced project's knowledge (re-synced by content hash at ask time); not stored per project.
- Demo identity (`X-Demo-User`) is not authentication.
- Deleting a project does not clear its browser-side review decisions.
