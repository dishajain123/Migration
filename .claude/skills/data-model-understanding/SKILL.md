---
name: data-model-understanding
description: Agent 1 - present and compare source/target data models from normalised project metadata; add metadata fields (constraints, keys, relationships). Use for Agent 1 and any metadata-model change.
---
- The model is `WorkbookModel` (tables, columns, mappings, unmapped, `foreignKeys`, `rules`, `gaps`); build/extend it in `domain/ingest/model.ts` (uploads) or `domain/parse.ts` (sample workbook). Keep `sheet`/`rowNo` provenance on every record.
- Declared structure only: primary keys (`TableDef.primaryKey`), foreign keys (`model.foreignKeys` → `Relationship` kind `FOREIGN KEY`), LOOKUP/JOIN mappings. Missing → "Not provided in the uploaded metadata" plus an entry in `model.gaps`.
- Declared vs listed column counts can differ: show both, never reconcile silently. Type comparison uses `domain/typeUtils.ts` `compat()`; unknown dialect pairs stay `unknown`.
- AI briefing (`services.ai.briefTable`) is optional and consent-gated; the deterministic view never depends on it.
- Sample profile specifics (sheet shapes A/B/C, index sheet, layers) live in `docs/DATA_DICTIONARY.md` and `domain/parse.ts` only.
