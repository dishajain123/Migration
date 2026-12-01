import Papa from 'papaparse';
import type { TabularConfig, TabularPurpose } from '@/types/project';

// CSV/TSV reader for schema lists, source-to-target mappings and rule lists. Headers are matched by normalised name
// against the synonym lists below; when the match is not clear the caller asks the user (see ColumnConfigDialog).

export interface FieldSpec { key: string; label: string; required: boolean; synonyms: string[] }

export const FIELDS: Record<TabularPurpose, FieldSpec[]> = {
  schema: [
    { key: 'table', label: 'Table / entity', required: true, synonyms: ['table', 'tablename', 'entity', 'entityname', 'object', 'objectname'] },
    { key: 'column', label: 'Column / field', required: true, synonyms: ['column', 'columnname', 'field', 'fieldname', 'attribute', 'attributename'] },
    { key: 'dataType', label: 'Data type', required: false, synonyms: ['datatype', 'type', 'columntype', 'fieldtype', 'sqltype'] },
    { key: 'nullable', label: 'Nullable / mandatory', required: false, synonyms: ['nullable', 'isnullable', 'null', 'mandatory', 'required', 'notnull'] },
    { key: 'primaryKey', label: 'Primary key flag', required: false, synonyms: ['pk', 'primarykey', 'iskey', 'key'] },
    { key: 'references', label: 'References (foreign key)', required: false, synonyms: ['references', 'referencedcolumn', 'referencedtable', 'foreignkey', 'fk', 'refersto', 'referenceto'] },
    { key: 'description', label: 'Description', required: false, synonyms: ['description', 'desc', 'definition', 'comment', 'comments'] },
  ],
  mapping: [
    { key: 'sourceTable', label: 'Source table', required: false, synonyms: ['sourcetable', 'srctable', 'sourceentity', 'fromtable', 'sourceobject', 'sourcetablename'] },
    { key: 'sourceColumn', label: 'Source column', required: true, synonyms: ['sourcecolumn', 'srccolumn', 'sourcefield', 'fromcolumn', 'sourceattribute', 'sourcecolumnname', 'sourceelement'] },
    { key: 'targetTable', label: 'Target table', required: true, synonyms: ['targettable', 'tgttable', 'targetentity', 'totable', 'destinationtable', 'targettablename'] },
    { key: 'targetColumn', label: 'Target column', required: true, synonyms: ['targetcolumn', 'tgtcolumn', 'targetfield', 'tocolumn', 'destinationcolumn', 'targetattribute', 'targetcolumnname'] },
    { key: 'mapType', label: 'Mapping type', required: false, synonyms: ['maptype', 'mappingtype', 'transformationtype', 'type'] },
    { key: 'remark', label: 'Transformation / remark', required: false, synonyms: ['remark', 'remarks', 'transformation', 'transformationlogic', 'logic', 'businessrule', 'rule', 'comments', 'notes'] },
    { key: 'sourceType', label: 'Source data type', required: false, synonyms: ['sourcedatatype', 'sourcetype'] },
    { key: 'targetType', label: 'Target data type', required: false, synonyms: ['targetdatatype', 'targettype'] },
  ],
  rules: [
    { key: 'name', label: 'Rule name / id', required: false, synonyms: ['rulename', 'name', 'ruleid', 'id'] },
    { key: 'table', label: 'Table / entity', required: false, synonyms: ['table', 'tablename', 'entity', 'targettable'] },
    { key: 'column', label: 'Column', required: false, synonyms: ['column', 'columnname', 'field', 'targetcolumn'] },
    { key: 'expression', label: 'Rule / expression', required: true, synonyms: ['expression', 'rule', 'logic', 'businessrule', 'formula', 'condition', 'derivationlogic'] },
    { key: 'description', label: 'Description', required: false, synonyms: ['description', 'desc', 'explanation', 'comment', 'comments'] },
  ],
};

export const PURPOSE_LABEL: Record<TabularPurpose, string> = { schema: 'Table / column list', mapping: 'Source-to-target mapping', rules: 'Business rules' };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function readRows(text: string): string[][] {
  return Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: true }).data.map((r) => r.map((c) => (c ?? '').trim()));
}

/** Field -> header text, matching each field to the first unused header whose normalised text is a synonym. */
function matchHeaders(header: string[], purpose: TabularPurpose): Record<string, string> {
  const used = new Set<number>();
  const out: Record<string, string> = {};
  for (const f of FIELDS[purpose]) {
    const idx = header.findIndex((h, i) => !used.has(i) && f.synonyms.includes(norm(h)));
    if (idx >= 0) { used.add(idx); out[f.key] = header[idx]; }
  }
  return out;
}

const complete = (purpose: TabularPurpose, cols: Record<string, string>) => FIELDS[purpose].filter((f) => f.required).every((f) => cols[f.key]);

/**
 * Pick the purpose and header row that explain the most columns. Returns null when no purpose has all its required
 * fields, or two purposes tie: the user is then asked to choose (nothing is assumed).
 */
export function inferTabular(rows: string[][], hint?: TabularPurpose): TabularConfig | null {
  const purposes: TabularPurpose[] = hint ? [hint] : ['mapping', 'schema', 'rules'];
  let best: { cfg: TabularConfig; score: number } | null = null; let tie = false;
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    for (const purpose of purposes) {
      const columns = matchHeaders(rows[r], purpose);
      if (!complete(purpose, columns)) continue;
      const score = Object.keys(columns).length;
      if (!best || score > best.score) { best = { cfg: { purpose, headerRow: r, columns }, score }; tie = false; }
      else if (score === best.score && purpose !== best.cfg.purpose && r === best.cfg.headerRow) tie = true;
    }
    if (best) break;
  }
  return best && !tie ? best.cfg : null;
}

export interface SchemaRow { table: string; column: string; dataType: string; nullable: boolean | null; primaryKey: boolean; description: string; references?: { table: string; column: string }; rowNo: number }

/** "Table.Column" or "Table(Column)" -> parts. Anything else is not a usable reference. */
export function parseReference(v: string): { table: string; column: string } | undefined {
  const m = /^\s*([^.()\s]+)\s*[.(]\s*([^)\s]+)\s*\)?\s*$/.exec(v);
  return m ? { table: m[1], column: m[2] } : undefined;
}
export interface MappingRecord { sourceTable: string; sourceColumn: string; targetTable: string; targetColumn: string; mapType: string; remark: string; sourceType: string; targetType: string; rowNo: number }
export interface RuleRecord { name: string; table: string; column: string; expression: string; description: string; rowNo: number }

function cellGetter(rows: string[][], cfg: TabularConfig) {
  const header = rows[cfg.headerRow] ?? [];
  const idx = (key: string): number => (cfg.columns[key] ? header.indexOf(cfg.columns[key]) : -1);
  return (row: string[], key: string): string => { const i = idx(key); return i >= 0 ? (row[i] ?? '') : ''; };
}

const YES = /^(y|yes|true|1|x|✓)$/i; const NO = /^(n|no|false|0)$/i;
function toNullable(raw: string, header: string): boolean | null {
  if (!raw) return null;
  const invert = ['mandatory', 'required', 'notnull'].includes(norm(header));
  if (/^not\s*null$/i.test(raw)) return false;
  if (/^null(able)?$/i.test(raw)) return true;
  if (YES.test(raw)) return invert ? false : true;
  if (NO.test(raw)) return invert ? true : false;
  return null;
}

export function parseSchemaRows(rows: string[][], cfg: TabularConfig): SchemaRow[] {
  const get = cellGetter(rows, cfg);
  const out: SchemaRow[] = [];
  rows.slice(cfg.headerRow + 1).forEach((r, i) => {
    const table = get(r, 'table'); const column = get(r, 'column');
    if (!table || !column) return;
    const ref = parseReference(get(r, 'references'));
    out.push({ table, column, dataType: get(r, 'dataType'), nullable: toNullable(get(r, 'nullable'), cfg.columns.nullable ?? ''), primaryKey: YES.test(get(r, 'primaryKey')), description: get(r, 'description'), ...(ref ? { references: ref } : {}), rowNo: cfg.headerRow + i + 2 });
  });
  return out;
}

export function parseMappingRows(rows: string[][], cfg: TabularConfig): MappingRecord[] {
  const get = cellGetter(rows, cfg);
  const out: MappingRecord[] = [];
  rows.slice(cfg.headerRow + 1).forEach((r, i) => {
    const m = { sourceTable: get(r, 'sourceTable'), sourceColumn: get(r, 'sourceColumn'), targetTable: get(r, 'targetTable'), targetColumn: get(r, 'targetColumn'), mapType: get(r, 'mapType'), remark: get(r, 'remark'), sourceType: get(r, 'sourceType'), targetType: get(r, 'targetType'), rowNo: cfg.headerRow + i + 2 };
    if (m.targetTable || m.targetColumn || m.sourceColumn) out.push(m);
  });
  return out;
}

export function parseRuleRows(rows: string[][], cfg: TabularConfig): RuleRecord[] {
  const get = cellGetter(rows, cfg);
  const out: RuleRecord[] = [];
  rows.slice(cfg.headerRow + 1).forEach((r, i) => {
    const expression = get(r, 'expression');
    if (expression) out.push({ name: get(r, 'name'), table: get(r, 'table'), column: get(r, 'column'), expression, description: get(r, 'description'), rowNo: cfg.headerRow + i + 2 });
  });
  return out;
}
