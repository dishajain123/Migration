import type { ColumnDef, ForeignKey, Layer, MappingRow, SheetInfo, SystemKind, TableDef, UnmappedColumn, UploadedRule, WorkbookModel } from '@/types';
import type { MigrationProject, ProjectFile } from '@/types/project';
import { looksLikeDdl, parseDdl } from './ddl';
import { parseJsonSchema } from './analyzeFile';
import { parseMappingRows, parseRuleRows, parseSchemaRows, readRows } from './tabular';

/*
 * Normalises a project's uploaded files into the shared metadata model (`WorkbookModel`) that every agent reads.
 * The model's `SystemKind` values are internal role keys: 'CrisMac' = the SOURCE system, 'TRAQ' = the TARGET system,
 * whatever the project calls them. Display names come from the project (`project.source.name` / `.target.name`).
 * Each table, column, mapping and rule keeps the uploaded file name and row as provenance in `sheet` / `rowNo`.
 */
export const SOURCE_ROLE: SystemKind = 'CrisMac';
export const TARGET_ROLE: SystemKind = 'TRAQ';

const splitCols = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function buildProjectModel(project: Pick<MigrationProject, 'source' | 'target'>, files: ProjectFile[]): WorkbookModel {
  const tables = new Map<string, TableDef>(); // key: role + lower-case name
  const key = (role: SystemKind, name: string) => `${role}:${name.toLowerCase()}`;
  const layerOf = (role: SystemKind): Layer => (role === SOURCE_ROLE ? 'CRISMAC' : 'MART');
  const colSets = new Map<string, Set<string>>();

  function ensureTable(role: SystemKind, name: string, sheet?: string): TableDef {
    const k = key(role, name);
    let t = tables.get(k);
    if (!t) { t = { name, system: role, layer: layerOf(role), sheet, columns: [] }; tables.set(k, t); colSets.set(k, new Set()); }
    return t;
  }
  function addColumn(t: TableDef, name: string, dataType: string, nullable: boolean | null, sheet: string, rowNo: number) {
    if (!name) return;
    const set = colSets.get(key(t.system, t.name))!;
    const lower = name.toLowerCase();
    if (set.has(lower)) {
      const existing = t.columns.find((c) => c.name.toLowerCase() === lower);
      if (existing && !existing.dataType && dataType) existing.dataType = dataType;
      if (existing && existing.nullable === null && nullable !== null) existing.nullable = nullable;
      return;
    }
    set.add(lower);
    const col: ColumnDef = { id: `${t.name}::${name}`, table: t.name, name, dataType, nullable, ordinal: t.columns.length + 1, traqOnly: false, sheet, rowNo };
    t.columns.push(col);
  }

  const mappings: MappingRow[] = [];
  const rules: UploadedRule[] = [];
  const foreignKeys: ForeignKey[] = [];
  const sheets: SheetInfo[] = [];
  const gaps: string[] = [];
  const ordered = [...files].sort((a, b) => a.name.localeCompare(b.name));

  // Pass 1: declared structure (DDL, schema lists, JSON). Defines which columns exist and their types.
  for (const f of ordered) {
    if (f.status !== 'parsed' && f.status !== 'needs-config') continue;
    const role = f.category === 'source' ? SOURCE_ROLE : f.category === 'target' ? TARGET_ROLE : null;
    if (!role) continue;
    if (f.format === 'sql' && looksLikeDdl(f.content)) {
      const ddl = parseDdl(f.content);
      for (const t of ddl.tables) {
        const td = ensureTable(role, t.name, f.name);
        t.columns.forEach((c) => addColumn(td, c.name, c.dataType, c.nullable, f.name, c.line));
        if (t.primaryKey.length) td.primaryKey = t.primaryKey;
      }
      ddl.foreignKeys.forEach((fk, i) => foreignKeys.push({ id: `${f.name}:fk${i}`, fromTable: fk.fromTable, fromColumn: fk.fromColumn, toTable: fk.toTable, toColumn: fk.toColumn, sheet: f.name, rowNo: fk.line }));
      sheets.push({ name: f.name, rowCount: ddl.tables.length, banner: `DDL (${role === SOURCE_ROLE ? project.source.name : project.target.name})`, kind: 'other', inScope: true });
    } else if (f.format === 'json') {
      const js = parseJsonSchema(f.content);
      if (!js) continue;
      for (const t of js) {
        const td = ensureTable(role, t.name, f.name);
        t.columns.forEach((c, i) => addColumn(td, c.name, c.dataType, c.nullable, f.name, i + 1));
        if (t.primaryKey.length) td.primaryKey = t.primaryKey;
      }
      sheets.push({ name: f.name, rowCount: js.length, banner: 'JSON schema', kind: 'other', inScope: true });
    } else if ((f.format === 'csv' || f.format === 'tsv') && f.config?.purpose === 'schema') {
      const rows = parseSchemaRows(readRows(f.content), f.config);
      const pk = new Map<string, string[]>();
      for (const r of rows) {
        const td = ensureTable(role, r.table, f.name);
        addColumn(td, r.column, r.dataType, r.nullable, f.name, r.rowNo);
        if (r.primaryKey) pk.set(td.name, [...(pk.get(td.name) ?? []), r.column]);
      }
      for (const [name, cols] of pk) ensureTable(role, name).primaryKey = cols;
      sheets.push({ name: f.name, rowCount: rows.length, banner: 'Table / column list', kind: 'other', inScope: true });
    }
  }

  // Pass 2: mappings and rules. Tables or columns named only here are created so the lineage stays complete.
  for (const f of ordered) {
    if (f.status !== 'parsed' || !(f.format === 'csv' || f.format === 'tsv') || !f.config) continue;
    const rows = readRows(f.content);
    if (f.config.purpose === 'mapping') {
      const list = parseMappingRows(rows, f.config);
      for (const r of list) {
        const m: MappingRow = {
          id: `${f.name}:${r.rowNo}`, sourceSystem: project.source.name, sourceTable: r.sourceTable, sourceColumn: r.sourceColumn,
          sourceColumns: splitCols(r.sourceColumn), sourceType: r.sourceType, targetTable: r.targetTable, targetColumn: r.targetColumn,
          targetType: r.targetType, mapType: r.mapType, remark: r.remark, sheet: f.name, rowNo: r.rowNo,
        };
        mappings.push(m);
        if (m.sourceTable) {
          const st = ensureTable(SOURCE_ROLE, m.sourceTable, f.name);
          m.sourceTable = st.name;
          m.sourceColumns.forEach((c) => addColumn(st, c, m.sourceColumns.length === 1 ? m.sourceType : '', null, f.name, m.rowNo));
        }
        if (m.targetTable) {
          const tt = ensureTable(TARGET_ROLE, m.targetTable, f.name);
          m.targetTable = tt.name;
          if (m.targetColumn) addColumn(tt, m.targetColumn, m.targetType, null, f.name, m.rowNo);
        }
      }
      sheets.push({ name: f.name, rowCount: list.length, banner: 'Source-to-target mapping', kind: 'C', inScope: true });
    } else if (f.config.purpose === 'rules') {
      const list = parseRuleRows(rows, f.config);
      list.forEach((r) => rules.push({ id: `rule:${f.name}:${r.rowNo}`, name: r.name, table: r.table, column: r.column, expression: r.expression, description: r.description, sheet: f.name, rowNo: r.rowNo }));
      sheets.push({ name: f.name, rowCount: list.length, banner: 'Business rules', kind: 'rules', inScope: true });
    }
  }

  // Source columns that no mapping row reads: the pool Agent 4 draws suggestions from.
  const used = new Set<string>();
  for (const m of mappings) for (const c of m.sourceColumns) used.add(`${m.sourceTable.toLowerCase()}.${c.toLowerCase()}`);
  const unmapped: UnmappedColumn[] = [];
  for (const t of tables.values()) {
    if (t.system !== SOURCE_ROLE) continue;
    for (const c of t.columns) {
      if (used.has(`${t.name.toLowerCase()}.${c.name.toLowerCase()}`)) continue;
      unmapped.push({ id: `u:${c.sheet}:${c.rowNo}:${t.name}.${c.name}`, sheet: c.sheet, sourceSystem: project.source.name, sourceTable: t.name, column: c.name, dataType: c.dataType, traqTable: '', traqColumn: '', decision: '', note: '', rowNo: c.rowNo });
    }
  }

  const hasRole = (role: SystemKind) => [...tables.values()].some((t) => t.system === role && t.columns.length > 0);
  if (!hasRole(SOURCE_ROLE)) gaps.push(`No ${project.source.name || 'source'} data model uploaded (DDL, schema list or JSON schema in the Source category).`);
  if (!hasRole(TARGET_ROLE)) gaps.push(`No ${project.target.name || 'target'} data model uploaded (DDL, schema list or JSON schema in the Target category).`);
  if (!mappings.length) gaps.push('No source-to-target mapping uploaded; Agent 4 can only suggest mappings, and lineage has no edges.');
  if (!files.some((f) => f.format === 'sql' && (f.category === 'source' || f.category === 'business-rules') && f.status === 'parsed')) gaps.push('No procedure or business-logic SQL uploaded; Agent 3 and rule conversion have nothing to analyse.');
  gaps.push('Only structure stated in uploaded files is shown. Primary keys, foreign keys and relationships appear only when declared.');

  return {
    tables: [...tables.values()], mappings, unmapped, daRules: [], decisionRows: [], sheets, outOfScope: [], foreignKeys, rules, gaps,
    loadedAt: new Date().toISOString(),
  };
}
