import type { FileCategory, FileFormat, FileStatus, TabularConfig, TabularPurpose } from '@/types/project';
import { looksLikeDdl, parseDdl } from './ddl';
import { inferTabular, PURPOSE_LABEL, parseMappingRows, parseRuleRows, parseSchemaRows, readRows } from './tabular';

export interface FileAnalysis { status: FileStatus; note: string; config?: TabularConfig }

export interface AnalyzeInput { format: FileFormat; category: FileCategory; content: string; binary: boolean; config?: TabularConfig }

/** Categories whose tables are turned into metadata; everything else is kept as context. */
const HINT: Partial<Record<FileCategory, TabularPurpose>> = { source: 'schema', target: 'schema', mapping: 'mapping', 'business-rules': 'rules' };

export const PROCEDURE_RE = /\bCREATE\s+(?:OR\s+(?:REPLACE|ALTER)\s+)?(?:PROC(?:EDURE)?|FUNCTION|TRIGGER|VIEW|PACKAGE)\b/i;

export interface JsonTable { name: string; primaryKey: string[]; columns: { name: string; dataType: string; nullable: boolean | null }[] }

/** Accepts `{ tables: [...] }` or a bare array of `{ name, columns: [{ name, type|dataType, nullable }] }`. Anything else is not read. */
export function parseJsonSchema(text: string): JsonTable[] | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(v) ? v : (v && typeof v === 'object' && Array.isArray((v as { tables?: unknown }).tables) ? (v as { tables: unknown[] }).tables : null);
  if (!list) return null;
  const tables: JsonTable[] = [];
  for (const t of list) {
    if (!t || typeof t !== 'object') return null;
    const o = t as Record<string, unknown>;
    if (typeof o.name !== 'string' || !Array.isArray(o.columns)) return null;
    const columns = (o.columns as unknown[]).map((c) => {
      const co = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      const dt = co.dataType ?? co.type;
      return { name: typeof co.name === 'string' ? co.name : '', dataType: typeof dt === 'string' ? dt : '', nullable: typeof co.nullable === 'boolean' ? co.nullable : null };
    }).filter((c) => c.name);
    const pk = Array.isArray(o.primaryKey) ? (o.primaryKey as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    tables.push({ name: o.name, primaryKey: pk, columns });
  }
  return tables.length ? tables : null;
}

/**
 * Decide what an uploaded file is and what could be read from it. Text only: nothing in an upload is executed, and
 * documents are never treated as instructions. When the structure is unclear the status is `needs-config` and the
 * user picks the columns (the returned `config` is then absent).
 */
export function analyzeFile(f: AnalyzeInput): FileAnalysis {
  if (f.binary || f.format === 'xlsx' || f.format === 'pdf') {
    return { status: 'stored-only', note: f.format === 'pdf'
      ? 'PDF kept for traceability but not read here. Export or copy its text to .txt/.md and upload that to use it.'
      : 'Workbook kept for traceability but not read here. Save each sheet as CSV and upload those files.' };
  }
  const hint = HINT[f.category];

  if (f.format === 'csv' || f.format === 'tsv') {
    const rows = readRows(f.content);
    if (rows.length < 2) return { status: 'error', note: 'Fewer than two rows: nothing to read.' };
    if (!hint) return { status: 'stored-only', note: `${rows.length - 1} data row(s), kept as ${f.category} context.` };
    const cfg = f.config ?? inferTabular(rows, hint === 'schema' ? undefined : hint);
    const useful = cfg && (hint !== 'schema' || cfg.purpose === 'schema' || cfg.purpose === 'mapping');
    if (!cfg || !useful) return { status: 'needs-config', note: `Could not tell which columns hold the ${PURPOSE_LABEL[hint].toLowerCase()} fields. Choose them.` };
    const count = cfg.purpose === 'schema' ? parseSchemaRows(rows, cfg).length : cfg.purpose === 'mapping' ? parseMappingRows(rows, cfg).length : parseRuleRows(rows, cfg).length;
    return { status: count ? 'parsed' : 'needs-config', config: cfg, note: count ? `${PURPOSE_LABEL[cfg.purpose]}: ${count} row(s) read (header on row ${cfg.headerRow + 1}).` : 'The chosen columns produced no rows.' };
  }

  if (f.format === 'sql') {
    if (f.category === 'documentation' || f.category === 'context' || f.category === 'sample-data' || f.category === 'output-template') return { status: 'stored-only', note: 'SQL kept as reference text (not executed).' };
    const ddl = looksLikeDdl(f.content) ? parseDdl(f.content) : null;
    const procs = (f.content.match(new RegExp(PROCEDURE_RE.source, 'gi')) ?? []).length;
    if (ddl && ddl.tables.length) {
      const cols = ddl.tables.reduce((n, t) => n + t.columns.length, 0);
      return { status: 'parsed', note: `DDL: ${ddl.tables.length} table(s), ${cols} column(s), ${ddl.foreignKeys.length} foreign key(s)${procs ? `; ${procs} routine(s) also found` : ''}${ddl.warnings.length ? `; ${ddl.warnings.length} warning(s)` : ''}. Not executed.` };
    }
    if (procs) return { status: 'parsed', note: `${procs} routine(s) found. Analysed as text in the SQL analyser; never executed.` };
    return { status: 'parsed', note: 'SQL script analysed as text; never executed. No CREATE TABLE or routine header found.' };
  }

  if (f.format === 'json') {
    const tables = parseJsonSchema(f.content);
    if (tables && hint === 'schema') return { status: 'parsed', note: `JSON schema: ${tables.length} table(s).` };
    try { JSON.parse(f.content); } catch { return { status: 'error', note: 'Not valid JSON.' }; }
    return { status: 'stored-only', note: 'JSON kept as context. Only { "tables": [{ name, columns: [{ name, type, nullable }] }] } is read as a schema.' };
  }

  if (f.format === 'xml' || f.format === 'yaml') return { status: 'stored-only', note: `${f.format.toUpperCase()} kept as project context for the assistant; it is not converted to metadata.` };
  return { status: 'stored-only', note: 'Text kept as project knowledge for the assistant.' };
}
