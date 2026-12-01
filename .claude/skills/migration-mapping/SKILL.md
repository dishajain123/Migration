---
name: migration-mapping
description: Agent 4 - source-to-target mapping suggestions, manual mappings, approve/reject, bulk approve, AI proposals. Use when changing suggestion scoring, the mapping store or review workflow.
---
- One authoritative store: `stores/reviewStore.ts` (`manualMappings`, `mappingDecisions`, `approvals`). Confirmed = manual, approved suggestion, or an uploaded/documented mapping row. Everything else is a suggestion.
- Engine: `domain/mappingEngine.ts` + `suggest.ts` (name tokens + type family + context); confidence is a deterministic heuristic labelled Simulated. AI proposals (`services.ai.proposeMappings`) are drafts validated against the schema (`AI_DRAFT`) and need human approval; consent-gated.
- Shapes: direct, transformed, conditional (remark text), one-to-many and many-to-one (a mapping row's `sourceColumns` list; several rows per target). Flag type incompatibility, truncation, target collisions, ambiguity.
- Decisions persist on the gateway per user AND project (`X-Project`) and locally per project (`scopedKey`). Changing a mapping re-validates dependent rules automatically because rule issues are derived from the current mappings (generic: `ruleIssues`; sample: `approvalWorkflow`).
