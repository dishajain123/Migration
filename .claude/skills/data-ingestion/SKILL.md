---
name: data-ingestion
description: Add or change how uploaded files are recognised, parsed and normalised into project metadata (new file format, new column synonyms, DDL dialect, duplicate/replace/reprocess behaviour). Use for any "support this file format" task.
---
# Data ingestion

Pipeline (all text-only, nothing executed): `readProjectFile` (File → decode UTF-8/16 or base64 for xlsx/pdf, hash) → `analyzeFile` (status `parsed | needs-config | stored-only | error` + note + `TabularConfig`) → saved on the gateway with original content → `buildProjectModel` (pass 1 structure: DDL/JSON/schema CSV; pass 2 mappings/rules) → `WorkbookModel`.

Add a format:
1. `domain/ingest/format.ts`: extension → `FileFormat`; add to `BINARY_FORMATS` only if it must be base64.
2. `analyzeFile.ts`: decide status/note per category; unclear structure → `needs-config` (never guess).
3. A reader in `domain/ingest/` (pure, returns plain records with line/row numbers) and a branch in `model.ts` that creates tables/columns/mappings/rules with `sheet` = file name, `rowNo` = row/line.
4. Tabular headers: extend `FIELDS` synonyms in `tabular.ts`; the user override is `ColumnConfigDialog` (`TabularConfig`).
5. XLSX/PDF are stored but unread (no parser dependency). Adding one means a dependency decision first; until then the UI tells users to export CSV/text.
Rules: sort files by name for stable output; role by category (`source`→SOURCE role, `target`→TARGET role); same-name tables are keyed per role; unknown tables named only in mappings are created with their columns; gaps go to `model.gaps`.
Duplicates: same content under another name is rejected; same name needs per-file Replace (keeps id). Reprocess re-runs `analyzeFile` on stored content.
