// DDL reader: CREATE TABLE (columns, nullability, primary and foreign keys) and ALTER TABLE ... ADD CONSTRAINT.
// Text parsing only. Nothing is executed. Anything it cannot read is reported in `warnings`, never guessed.

export interface DdlColumn { name: string; dataType: string; nullable: boolean | null; line: number }
export interface DdlTable { name: string; columns: DdlColumn[]; primaryKey: string[]; line: number }
export interface DdlForeignKey { fromTable: string; fromColumn: string; toTable: string; toColumn: string; line: number }
export interface DdlResult { tables: DdlTable[]; foreignKeys: DdlForeignKey[]; warnings: string[] }

/** Blank out comments and keep line breaks so offsets still map to line numbers. */
function stripComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, (m) => ' '.repeat(m.length));
}

/** `[dbo].[Orders]`, `"s"."T"`, `` `t` `` -> `Orders` (schema dropped, quotes removed). */
export function cleanIdent(raw: string): string {
  const parts = raw.trim().split('.').map((p) => p.trim().replace(/^[\["`]+|[\]"`]+$/g, ''));
  return parts[parts.length - 1] ?? '';
}

function splitTopLevel(body: string): string[] {
  const out: string[] = [];
  let depth = 0; let cur = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;
const identList = (s: string) => s.split(',').map(cleanIdent).filter(Boolean);
const IDENT = String.raw`(?:\[[^\]]+\]|"[^"]+"|` + '`[^`]+`' + String.raw`|[\w$#@]+)`;
const QNAME = `${IDENT}(?:\\s*\\.\\s*${IDENT})*`;

const CONSTRAINT_START = /^(?:CONSTRAINT\b|PRIMARY\s+KEY\b|FOREIGN\s+KEY\b|UNIQUE\b|CHECK\b|INDEX\b|KEY\b)/i;
const COLUMN_STOP = /\b(?:NOT\s+NULL|NULL|PRIMARY\s+KEY|DEFAULT|IDENTITY|GENERATED|CONSTRAINT|REFERENCES|UNIQUE|CHECK|COLLATE|AUTO_INCREMENT|COMMENT|ENCRYPTED|ROWGUIDCOL)\b/i;

export function parseDdl(sqlText: string): DdlResult {
  const sql = stripComments(sqlText);
  const result: DdlResult = { tables: [], foreignKeys: [], warnings: [] };

  const createRe = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:(?:GLOBAL\\s+)?TEMPORARY\\s+|EXTERNAL\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${QNAME})\\s*\\(`, 'gi');
  for (let m = createRe.exec(sql); m; m = createRe.exec(sql)) {
    const start = createRe.lastIndex;
    let depth = 1; let i = start;
    for (; i < sql.length && depth > 0; i++) { if (sql[i] === '(') depth++; else if (sql[i] === ')') depth--; }
    if (depth !== 0) { result.warnings.push(`Unbalanced parentheses in CREATE TABLE ${cleanIdent(m[1])}; skipped.`); continue; }
    const body = sql.slice(start, i - 1);
    const table: DdlTable = { name: cleanIdent(m[1]), columns: [], primaryKey: [], line: lineAt(sql, m.index) };
    let offset = start;
    for (const part of splitTopLevel(body)) {
      const at = sql.indexOf(part, offset);
      if (at >= 0) offset = at;
      const line = lineAt(sql, offset);
      if (CONSTRAINT_START.test(part)) {
        const pk = /PRIMARY\s+KEY\s*(?:CLUSTERED\s+|NONCLUSTERED\s+)?\(([^)]*)\)/i.exec(part);
        if (pk) table.primaryKey = identList(pk[1].replace(/\b(?:ASC|DESC)\b/gi, ''));
        const fk = new RegExp(`FOREIGN\\s+KEY\\s*\\(([^)]*)\\)\\s*REFERENCES\\s+(${QNAME})\\s*\\(([^)]*)\\)`, 'i').exec(part);
        if (fk) {
          const from = identList(fk[1]); const to = identList(fk[3]);
          from.forEach((c, k) => result.foreignKeys.push({ fromTable: table.name, fromColumn: c, toTable: cleanIdent(fk[2]), toColumn: to[k] ?? '', line }));
        }
        continue;
      }
      const nm = new RegExp(`^(${IDENT})\\s+([\\s\\S]*)$`).exec(part);
      if (!nm) { result.warnings.push(`Line ${line}: could not read column definition "${part.slice(0, 60)}".`); continue; }
      const rest = nm[2];
      const stop = COLUMN_STOP.exec(rest);
      const dataType = (stop ? rest.slice(0, stop.index) : rest).replace(/\s+/g, ' ').trim();
      const nullable = /\bNOT\s+NULL\b/i.test(rest) || /\bPRIMARY\s+KEY\b/i.test(rest) ? false : /\bNULL\b/i.test(rest) ? true : null;
      const col: DdlColumn = { name: cleanIdent(nm[1]), dataType, nullable, line };
      table.columns.push(col);
      if (/\bPRIMARY\s+KEY\b/i.test(rest)) table.primaryKey = [...table.primaryKey, col.name];
      const ref = new RegExp(`REFERENCES\\s+(${QNAME})\\s*\\(([^)]*)\\)`, 'i').exec(rest);
      if (ref) result.foreignKeys.push({ fromTable: table.name, fromColumn: col.name, toTable: cleanIdent(ref[1]), toColumn: cleanIdent(ref[2]), line });
    }
    result.tables.push(table);
  }

  const alterRe = new RegExp(`ALTER\\s+TABLE\\s+(?:ONLY\\s+)?(${QNAME})\\s+ADD\\s+(?:CONSTRAINT\\s+${IDENT}\\s+)?(PRIMARY\\s+KEY|FOREIGN\\s+KEY)\\s*\\(([^)]*)\\)(?:\\s*REFERENCES\\s+(${QNAME})\\s*\\(([^)]*)\\))?`, 'gi');
  for (let m = alterRe.exec(sql); m; m = alterRe.exec(sql)) {
    const tableName = cleanIdent(m[1]);
    const cols = identList(m[3]);
    if (/^PRIMARY/i.test(m[2])) {
      const t = result.tables.find((x) => x.name.toLowerCase() === tableName.toLowerCase());
      if (t) t.primaryKey = cols; else result.warnings.push(`ALTER TABLE ${tableName} ADD PRIMARY KEY: the table is not defined in this file.`);
    } else if (m[4]) {
      const to = identList(m[5] ?? '');
      cols.forEach((c, k) => result.foreignKeys.push({ fromTable: tableName, fromColumn: c, toTable: cleanIdent(m[4]), toColumn: to[k] ?? '', line: lineAt(sql, m.index) }));
    }
  }
  return result;
}

/** True when the text defines at least one table (used to tell DDL from procedure SQL). */
export function looksLikeDdl(sql: string): boolean {
  return /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL\s+)?TEMPORARY\s+|EXTERNAL\s+)?TABLE\b/i.test(stripComments(sql));
}
