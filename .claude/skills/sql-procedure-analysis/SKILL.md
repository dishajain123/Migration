---
name: sql-procedure-analysis
description: Agent 3 - analyse uploaded SQL, stored procedures and rule logic (statements, reads/writes, guards, parameters, unsupported constructs). Use when changing the SQL parser, dialect support or procedure-to-target traceability.
---
- Parser: `domain/sqlParse.ts` (`analyzeProcSql(info, sql)`; deterministic pattern matching, not AI, never executes). Statements carry verbatim text, `expressionFull`, `where`, `joins`, `aliases`, `guards`, line numbers. It reports what the text says; dynamic SQL and unreadable constructs become warnings.
- Dialects: the parser targets T-SQL-style syntax. To support another dialect, extend statement splitting/identifier normalisation (`normName`) behind the same `ProcSource` output; do not fork the consumers. Unsupported constructs must surface as `unsupported`/warnings.
- Uploaded SQL reaches the parser through `services/procSource.ts` (`projectSqlFiles`: source/business-rules category, not pure DDL). Names default to the file name.
- Traceability (`domain/procTrace.ts`): written column name equals a target column name (derived, labelled name match). No generation of target SQL. Procedures with no link say so.
- Sample profile only: 14 sample procedures + `dd_export.csv` (`public/data/latest dd output/`), FPM_DA_RULES rows, `DD export` tab.
- Procedure-derived rules flow to Agent 5 (`kind: 'derivation'`, provenance file:line) and to chatbot chunks; keep both in step.
