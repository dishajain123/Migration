import type { FileCategory, FileFormat, FileStatus, SchemaStats, TabularConfig, TabularPurpose } from '@/types/project';
import { looksLikeDdl } from './ddl';
import { extractSchema, schemaStats } from './schema';
import { inferTabular, PURPOSE_LABEL, parseMappingRows, parseRuleRows, readRows } from './tabular';

export interface FileAnalysis { status: FileStatus; note: string; config?: TabularConfig; stats?: SchemaStats }

export interface AnalyzeInput { format: FileFormat; category: FileCategory; content: string; binary: boolean; config?: TabularConfig }

/** Categories whose tables are turned into metadata; everything else is kept as context. */
const HINT: Partial<Record<FileCategory, TabularPurpose>> = { source: 'schema', target: 'schema', mapping: 'mapping', 'business-rules': 'rules' };

export const PROCEDURE_RE = /\bCREATE\s+(?:OR\s+(?:REPLACE|ALTER)\s+)?(?:PROC(?:EDURE)?|FUNCTION|TRIGGER|VIEW|PACKAGE)\b/i;

/** Categories that are kept as reference text (for the assistant, retrieval and conversion prompts) rather than parsed into metadata. */
const CONTEXT_ONLY: ReadonlySet<FileCategory> = new Set<FileCategory>(['documentation', 'context', 'sample-data', 'output-template', 'target-syntax']);

const SCHEMA_HELP = 'Supported: SQL DDL (CREATE TABLE), a table/column list (CSV or Excel sheet), JSON { "tables": [...] }, or XML <table><column/></table> / XSD.';

/**
 * Decide what an uploaded file is and what could be read from it. Text only: nothing in an upload is executed, and
 * documents are never treated as instructions. When the structure is unclear the status is `needs-config` and the
 * user picks the columns (the returned `config` is then absent).
 */
export function analyzeFile(f: AnalyzeInput): FileAnalysis {
  if (f.format === 'pdf' || f.binary) {
    return { status: 'stored-only', note: 'PDF kept for traceability but not read here. Copy its text into a .txt/.md file and upload that to use it.' };
  }
  if (f.format === 'xlsx') {
    return { status: 'error', note: 'The workbook could not be read. Save the sheets as CSV and upload those.' };
  }
  const hint = HINT[f.category];
  const isCsv = f.format === 'csv' || f.format === 'tsv';

  if (CONTEXT_ONLY.has(f.category)) {
    const label = f.category === 'target-syntax' ? 'Target syntax reference' : 'Reference text';
    if (isCsv) return { status: 'stored-only', note: `${label}: ${Math.max(0, readRows(f.content).length - 1)} data row(s), kept for the assistant and rule conversion.` };
    if (f.format === 'json') { try { JSON.parse(f.content); } catch { return { status: 'error', note: 'Not valid JSON.' }; } }
    return { status: 'stored-only', note: `${label}, kept for the assistant and rule conversion (not executed).` };
  }

  if (isCsv) {
    const rows = readRows(f.content);
    if (rows.length < 2) return { status: 'error', note: 'Fewer than two rows: nothing to read.' };
    if (!hint) return { status: 'stored-only', note: `${rows.length - 1} data row(s), kept as ${f.category} context.` };
    const cfg = f.config ?? inferTabular(rows, hint === 'schema' ? undefined : hint);
    const useful = cfg && (hint !== 'schema' || cfg.purpose === 'schema' || cfg.purpose === 'mapping');
    if (!cfg || !useful) return { status: 'needs-config', note: `Could not tell which columns hold the ${PURPOSE_LABEL[hint].toLowerCase()} fields. Choose them.` };
    if (cfg.purpose === 'schema') {
      const schema = extractSchema({ format: f.format, content: f.content, config: cfg });
      if (!schema) return { status: 'needs-config', config: cfg, note: 'The chosen columns produced no tables. Check the table and column choices.' };
      const s = schemaStats(schema);
      return { status: 'parsed', config: cfg, stats: s, note: `Table list: ${s.tables} table(s), ${s.columns} column(s), ${s.primaryKeys} with a primary key, ${s.foreignKeys} foreign key(s) (header on row ${cfg.headerRow + 1}).` };
    }
    const count = cfg.purpose === 'mapping' ? parseMappingRows(rows, cfg).length : parseRuleRows(rows, cfg).length;
    return { status: count ? 'parsed' : 'needs-config', config: cfg, note: count ? `${PURPOSE_LABEL[cfg.purpose]}: ${count} row(s) read (header on row ${cfg.headerRow + 1}).` : 'The chosen columns produced no rows.' };
  }

  if (f.format === 'sql') {
    const schema = looksLikeDdl(f.content) ? extractSchema({ format: 'sql', content: f.content }) : null;
    const procs = (f.content.match(new RegExp(PROCEDURE_RE.source, 'gi')) ?? []).length;
    if (schema) {
      const s = schemaStats(schema);
      return { status: 'parsed', stats: s, note: `DDL: ${s.tables} table(s), ${s.columns} column(s), ${s.primaryKeys} with a primary key, ${s.foreignKeys} foreign key(s)${procs ? `; ${procs} routine(s) also found` : ''}${schema.warnings.length ? `; ${schema.warnings.length} warning(s)` : ''}. Not executed.` };
    }
    if (procs) return { status: 'parsed', note: `${procs} routine(s) found. Analysed as text in the SQL analyser; never executed.` };
    if (hint === 'schema') return { status: 'error', note: `No CREATE TABLE found. ${SCHEMA_HELP}` };
    return { status: 'parsed', note: 'SQL script analysed as text; never executed. No CREATE TABLE or routine header found.' };
  }

  if (f.format === 'json') {
    try { JSON.parse(f.content); } catch { return { status: 'error', note: 'Not valid JSON.' }; }
    const schema = extractSchema({ format: 'json', content: f.content });
    if (schema && hint === 'schema') {
      const s = schemaStats(schema);
      return { status: 'parsed', stats: s, note: `JSON schema: ${s.tables} table(s), ${s.columns} column(s), ${s.foreignKeys} foreign key(s).` };
    }
    if (hint === 'schema') return { status: 'error', note: `No tables found. ${SCHEMA_HELP}` };
    return { status: 'stored-only', note: 'JSON kept as context.' };
  }

  if (f.format === 'xml') {
    if (hint === 'schema') {
      const schema = extractSchema({ format: 'xml', content: f.content });
      if (!schema) return { status: 'error', note: `No tables found, or the XML is not well formed. ${SCHEMA_HELP}` };
      const s = schemaStats(schema);
      return { status: 'parsed', stats: s, note: `XML schema: ${s.tables} table(s), ${s.columns} column(s), ${s.foreignKeys} foreign key(s).` };
    }
    return { status: 'stored-only', note: 'XML kept as project context for the assistant.' };
  }

  if (hint === 'schema') return { status: 'error', note: `This format cannot define a data model. ${SCHEMA_HELP}` };
  return { status: 'stored-only', note: 'Text kept as project knowledge for the assistant.' };
}
