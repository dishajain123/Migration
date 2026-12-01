---
name: data-ingestion
description: Add or change how uploaded files are recognised, parsed and normalised into project metadata (new file format, column synonyms, DDL/XML/JSON schema shapes, Excel, duplicate/replace/reprocess, the New Project wizard). Use for any "support this file format" task.
---
# Data ingestion

Pipeline (text only, nothing executed): `readProjectFiles` (File → decode UTF-8/16; `.xlsx` → one CSV file per sheet via `ingest/xlsx.ts`; hash) → `analyzeFile` (status `parsed | needs-config | stored-only | error`, note, `TabularConfig`, `stats`) → saved on the gateway with original content → `buildProjectModel` → `WorkbookModel` (`generic: true`).

- **One schema reader**: `ingest/schema.ts` `extractSchema({format, content, config})` returns tables/columns/types/nullability/PK/FK for DDL (`ddl.ts`), JSON, XML/XSD (`xml.ts`) and CSV table lists (`tabular.ts`, `FIELDS.schema`). `analyzeFile` (stats, validation), `model.ts` (metadata) and the preview dialog all use it; add a format by teaching `extractSchema`, not the consumers.
- **Categories**: `source` / `target` files only ever define that side. `target-syntax` is optional reference text (retrieved for conversion prompts, `Functions:` list or JSON `functions` enables function checks). `mapping`, `business-rules`, `output-template`, `documentation`, `context`, `sample-data` as before.
- **Wizard**: `features/projects/NewProjectPage.tsx` (details → source → target → optional syntax). `StagedUpload` parses in the browser, previews (`FilePreviewDialog`), refuses duplicates across sections, and `createWithFiles` saves everything after validation (each side needs ≥1 table).
- Unclear CSV → `needs-config` + `ColumnConfigDialog` (works for staged and saved files via a `load` callback). PDFs are stored, unread. Unique/check constraints and defaults are not read (stated in `model.gaps`).
- Rules: sort files by name for stable output; same-name tables are keyed per role; tables named only in mappings are created; gaps go to `model.gaps`; duplicate content under another name is rejected, same name needs Replace; Reprocess re-runs `analyzeFile` on stored content.
- Generic-only engine behaviour is gated on `model.generic` (e.g. Agent 4's `source-schema` candidate pool and key/table-name bonuses), so the CrisMAC sample is unaffected.
