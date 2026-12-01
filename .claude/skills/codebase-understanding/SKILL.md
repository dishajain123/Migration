---
name: codebase-understanding
description: Orient yourself in the migration platform before changing it: data flow, module map, where a symptom usually lives. Use at the start of any non-trivial task or when a short prompt ("fix the mapping issue") does not name files.
---
# Orientation (read this, then open only the files it points to)

**Data flow**: upload → `services/projectFiles.ts` (decode, hash, `analyzeFile`) → gateway `projects` store → `loadActiveProject()` (`services/projectData.ts`) → `buildProjectModel` (`domain/ingest/model.ts`) = `WorkbookModel` → `getWorkbook()` → agent services (`services/mock/*`) → selectors (`domain/*`) → pages. Procedure SQL: `services/procSource.ts` → `domain/sqlParse.ts` → `ProcSource`. Chat: `services/chat/knowledgeSource.ts` → chunks → gateway KB → `server/src/chatbot`.

**Symptom → place**
- Wrong/missing table, column, type, key after upload → `domain/ingest/{ddl,tabular,model,analyzeFile}.ts`.
- File shows "Needs columns"/wrong purpose → `tabular.ts` `FIELDS` synonyms, `ColumnConfigDialog`.
- Agent 1 views → `services/mock/dataModel.ts`, `domain/selectors.ts`. Agent 2 → `domain/lineageFlow.ts`. Agent 3 → `domain/sqlParse.ts`, `procTrace.ts`. Agent 4 → `domain/mappingEngine.ts`, `suggest.ts`, `stores/reviewStore.ts`. Agent 5 → generic `domain/projectConversion.ts`; sample profile `domain/ruleConversion/`.
- AI output rejected/ungrounded → `domain/aiPrompts.ts`, `projectConversion.ts` (`outputIssues`), `server/src/chatbot/prompt.ts`.
- Cross-project leakage → `services/activeProject.ts` `scopedKey`, `X-Project` in `aiGateway.ts`.
- Hard-coded CrisMAC/TRAQ text → replace with `useActiveProject()` names; sample-only content behind `builtIn`.

**Search discipline**: Grep for the symbol/string first; read the function, then its callers. Skip `public/data`, `server/.data`, `node_modules`, `dist`.
