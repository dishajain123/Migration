# Migration Intelligence Platform

AI-assisted migration of data models and business rules between **any** source and target system. Create a project, name the systems, upload metadata (DDL, CSV schemas/mappings, JSON), SQL and procedures, business rules, documentation and an output template; five agents analyse the normalised metadata and help map, convert, validate and export. The CrisMAC → TRAQ migration ships as an optional **sample project** (`sample-crismac-traq`).

## Run

1. `npm install`
2. `npm run dev:all` (web on the printed URL + gateway on `127.0.0.1:8787`). `npm run dev` alone runs only the sample; projects, AI and chat need the gateway (`npm run gateway`).
3. Sign in (demo login), open **Projects**. Provider keys: `.env` (see `.env.example`) or **AI Settings**.
4. `npm run typecheck` · `npm test` · `npm run build`.

## Workflow
Create project → configure source/target → upload files (set category; pick columns when a CSV is not recognised) → parse and normalise → **Data Model** → **Lineage** / **Procedures** → **Mapping** (review, approve) → **Rules** (convert, validate, export). Switching project reloads the app so nothing leaks between projects.

## Supported uploads
Data models (source and target, uploaded when creating the project): SQL DDL (CREATE TABLE with PK/FK), CSV or Excel table lists (Table, Column, Type, Nullable, PK, References), JSON schema (`{ "tables": [{ name, columns: [{ name, type, nullable, references }] }] }`), XML (`<table><column/></table>`) or XSD. Also: source-to-target mapping and rule lists (CSV/Excel), SQL procedures (analysed as text, never executed), and optional target syntax (spec, DSL, templates, function list as text/Markdown/JSON/CSV, or typed notes). PDFs are stored but not read: upload their text. Excel sheets become one file each.

## AI
Optional and explicit: a project must allow sending its content to the provider. Only retrieved excerpts are sent; model output is validated against the project's metadata and is never auto-approved. Outputs are labelled deterministic / `AI · provider · model` / `Simulated`.

## Layout
`src/domain` (pure logic, `ingest/` for uploads) → `src/services` (interfaces, mock + HTTP) → `src/stores` → `src/features/*` → `src/components`; `server/` is the gateway (AI providers, chat, projects). Developer harness: `CLAUDE.md`, `.claude/`. Status and limits: `docs/IMPLEMENTATION_PLAN.md`; architecture: `docs/ARCHITECTURE.md`; gateway routes: `docs/AI_GATEWAY.md`.
