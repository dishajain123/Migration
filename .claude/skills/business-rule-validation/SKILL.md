---
name: business-rule-validation
description: Agent 5 - extract, convert, validate, approve and export business rules (generic projects and the CrisMAC→TRAQ profile). Use when changing rule conversion, validation checks or exports.
---
## Generic (any source/target) - `domain/projectConversion.ts`, `features/rules/generic/`, `stores/projectRuleStore.ts`
- `collectSourceRules` (uploaded SQL → one rule per written column with verbatim logic + file:line; rule-list CSV rows) → `resolveRules` (Agent 4 mappings via `resolveColumn`) → `ruleIssues` (mapping blockers, unsupported constructs, expression checks) → AI draft (`services.ai.convertProjectRules`) or manual expression → reviewer approval → `validatedExport` / `reviewReport`.
- Blocking errors: unmapped/ambiguous/suggested/name-match columns, empty/placeholder/unbalanced expression, unknown target column, source column left in output, unresolved `@param`, function outside the project's `Functions:` list. Warnings: unverified functions, unsupported source constructs.
- Target syntax = project `targetSyntaxNotes` + uploaded specs (retrieved excerpts). Never claim syntax support without them. Output layout = uploaded output-template CSV header; unfillable columns are reported.
- Approved rules that later gain an error are excluded from the validated export until fixed and re-approved.
## Sample profile - `domain/ruleConversion/` (CrisMAC SQL → TRAQ rules, dd_export / FPM_DA_RULES layouts, `[[UNMAPPED]]`/`[[PARAM]]` placeholders block export). Engine-syntax checks stay separate from workbook data; the evidence for each translation is cited in the header and issue messages of `translate.ts`, `ddTraq.ts` and `timeKey.ts`. New mappings go into Agent 4's store, never a separate list.
## Validation tab
`services.rules.validate` runs metadata checks over mappings (C1–C8); results are deterministic.
