import type { FileFormat, SchemaStats, TabularConfig } from '@/types/project';
import { looksLikeDdl, parseDdl } from './ddl';
import { parseSchemaRows, readRows } from './tabular';
import { xmlSchema } from './xml';

/** One format-neutral view of a data-model file: tables, columns, keys. Every reader (DDL, schema list, JSON, XML) produces it. */
export interface SchemaColumn { name: string; dataType: string; nullable: boolean | null; line: number }
export interface SchemaTable { name: string; columns: SchemaColumn[]; primaryKey: string[]; line: number }
export interface SchemaForeignKey { fromTable: string; fromColumn: string; toTable: string; toColumn: string; line: number }
export interface ExtractedSchema { tables: SchemaTable[]; foreignKeys: SchemaForeignKey[]; warnings: string[] }

/** `{ "tables": [...] }` or a bare array. Columns may carry `references: "Table.Column"`; tables may list `foreignKeys`. */
export function parseJsonSchema(text: string): ExtractedSchema | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(v) ? v : (v && typeof v === 'object' && Array.isArray((v as { tables?: unknown }).tables) ? (v as { tables: unknown[] }).tables : null);
  if (!list) return null;
  const out: ExtractedSchema = { tables: [], foreignKeys: [], warnings: [] };
  const refOf = (r: unknown): { table: string; column: string } | null => {
    if (typeof r === 'string') { const m = /^\s*([^.()\s]+)\s*[.(]\s*([^)\s]+)\s*\)?\s*$/.exec(r); return m ? { table: m[1], column: m[2] } : null; }
    if (r && typeof r === 'object') { const o = r as Record<string, unknown>; return typeof o.table === 'string' && typeof o.column === 'string' ? { table: o.table, column: o.column } : null; }
    return null;
  };
  list.forEach((t, ti) => {
    if (!t || typeof t !== 'object') return;
    const o = t as Record<string, unknown>;
    if (typeof o.name !== 'string' || !Array.isArray(o.columns)) { out.warnings.push(`Entry ${ti + 1} is not a table with a name and columns; skipped.`); return; }
    const pk = Array.isArray(o.primaryKey) ? (o.primaryKey as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const columns: SchemaColumn[] = [];
    (o.columns as unknown[]).forEach((c, ci) => {
      const co = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      if (typeof co.name !== 'string' || !co.name) return;
      const dt = co.dataType ?? co.type;
      columns.push({ name: co.name, dataType: typeof dt === 'string' ? dt : '', nullable: typeof co.nullable === 'boolean' ? co.nullable : null, line: ci + 1 });
      if (co.primaryKey === true) pk.push(co.name);
      const ref = refOf(co.references);
      if (ref) out.foreignKeys.push({ fromTable: o.name as string, fromColumn: co.name, toTable: ref.table, toColumn: ref.column, line: ci + 1 });
    });
    for (const fk of Array.isArray(o.foreignKeys) ? o.foreignKeys : []) {
      const fo = (fk && typeof fk === 'object' ? fk : {}) as Record<string, unknown>;
      const ref = refOf(fo.references);
      if (typeof fo.column === 'string' && ref) out.foreignKeys.push({ fromTable: o.name, fromColumn: fo.column, toTable: ref.table, toColumn: ref.column, line: ti + 1 });
    }
    out.tables.push({ name: o.name, columns, primaryKey: Array.from(new Set(pk)), line: ti + 1 });
  });
  return out.tables.length ? out : null;
}

function fromRows(content: string, config: TabularConfig): ExtractedSchema {
  const out: ExtractedSchema = { tables: [], foreignKeys: [], warnings: [] };
  const byName = new Map<string, SchemaTable>();
  for (const r of parseSchemaRows(readRows(content), config)) {
    let t = byName.get(r.table.toLowerCase());
    if (!t) { t = { name: r.table, columns: [], primaryKey: [], line: r.rowNo }; byName.set(r.table.toLowerCase(), t); out.tables.push(t); }
    if (t.columns.some((c) => c.name.toLowerCase() === r.column.toLowerCase())) { out.warnings.push(`Row ${r.rowNo}: ${r.table}.${r.column} is listed twice; the first is kept.`); continue; }
    t.columns.push({ name: r.column, dataType: r.dataType, nullable: r.nullable, line: r.rowNo });
    if (r.primaryKey) t.primaryKey.push(r.column);
    if (r.references) out.foreignKeys.push({ fromTable: r.table, fromColumn: r.column, toTable: r.references.table, toColumn: r.references.column, line: r.rowNo });
  }
  return out;
}

/**
 * Read the data model a file declares, or null if it does not declare one. Text only: nothing is executed.
 * `format`/`content` come from the stored file; `config` is the column choice for CSV schema lists.
 */
export function extractSchema(f: { format: FileFormat; content: string; config?: TabularConfig }): ExtractedSchema | null {
  if (f.format === 'sql') {
    if (!looksLikeDdl(f.content)) return null;
    const d = parseDdl(f.content);
    return d.tables.length ? { tables: d.tables.map((t) => ({ name: t.name, columns: t.columns, primaryKey: t.primaryKey, line: t.line })), foreignKeys: d.foreignKeys, warnings: d.warnings } : null;
  }
  if (f.format === 'json') return parseJsonSchema(f.content);
  if (f.format === 'xml') {
    const x = xmlSchema(f.content);
    if (!x) return null;
    const fks: SchemaForeignKey[] = [];
    const tables = x.tables.map((t): SchemaTable => {
      for (const c of t.columns) if (c.references) fks.push({ fromTable: t.name, fromColumn: c.name, toTable: c.references.table, toColumn: c.references.column, line: c.line });
      return { name: t.name, columns: t.columns.map((c) => ({ name: c.name, dataType: c.dataType, nullable: c.nullable, line: c.line })), primaryKey: t.columns.filter((c) => c.primaryKey).map((c) => c.name), line: t.line };
    });
    return { tables, foreignKeys: fks, warnings: x.warnings };
  }
  if ((f.format === 'csv' || f.format === 'tsv') && f.config?.purpose === 'schema') {
    const s = fromRows(f.content, f.config);
    return s.tables.length ? s : null;
  }
  return null;
}

export function schemaStats(s: ExtractedSchema): SchemaStats {
  return { tables: s.tables.length, columns: s.tables.reduce((n, t) => n + t.columns.length, 0), primaryKeys: s.tables.filter((t) => t.primaryKey.length > 0).length, foreignKeys: s.foreignKeys.length };
}
