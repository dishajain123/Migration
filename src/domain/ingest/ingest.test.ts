import { describe, expect, it } from 'vitest';
import { analyseTable } from '../mappingEngine';
import { allowedFunctions, buildConversionInput, hasTargetSyntax, parseConversionOutput, type ResolvedRule } from '../projectConversion';
import type { FileCategory, ProjectFile } from '@/types/project';
import { analyzeFile } from './analyzeFile';
import { parseDdl } from './ddl';
import { buildProjectModel } from './model';
import { extractSchema } from './schema';
import { readXlsx } from './xlsx';
import { parseXml, xmlSchema } from './xml';

function file(name: string, format: ProjectFile['format'], category: FileCategory, content: string): ProjectFile {
  const a = analyzeFile({ format, category, content, binary: false });
  return { id: name, name, size: content.length, category, format, hash: name, uploadedAt: '', binary: false, ...a, content };
}

const SRC_DDL = `CREATE TABLE EMP (EMP_ID NUMBER(10) NOT NULL PRIMARY KEY, EMAIL VARCHAR2(80), SALARY NUMBER(12,2), DEPT_ID NUMBER(10));
CREATE TABLE DEPT (DEPT_ID NUMBER(10) NOT NULL, NAME VARCHAR2(40), CONSTRAINT PK_DEPT PRIMARY KEY (DEPT_ID));
ALTER TABLE EMP ADD CONSTRAINT FK_EMP_DEPT FOREIGN KEY (DEPT_ID) REFERENCES DEPT (DEPT_ID);`;
const TGT_DDL = 'CREATE TABLE payee (payee_id integer primary key, email varchar(80), monthly_pay numeric(12,2));';

describe('DDL', () => {
  it('reads tables, types, nullability, primary and foreign keys', () => {
    const d = parseDdl(SRC_DDL);
    expect(d.tables.map((t) => t.name)).toEqual(['EMP', 'DEPT']);
    expect(d.tables[0].columns.map((c) => c.name)).toEqual(['EMP_ID', 'EMAIL', 'SALARY', 'DEPT_ID']);
    expect(d.tables[0].columns[0]).toMatchObject({ dataType: 'NUMBER(10)', nullable: false });
    expect(d.tables[0].primaryKey).toEqual(['EMP_ID']);
    expect(d.tables[1].primaryKey).toEqual(['DEPT_ID']);
    expect(d.foreignKeys).toMatchObject([{ fromTable: 'EMP', fromColumn: 'DEPT_ID', toTable: 'DEPT', toColumn: 'DEPT_ID' }]);
  });

  it('reports stats and refuses non-model SQL in the source category', () => {
    const f = file('src.sql', 'sql', 'source', SRC_DDL);
    expect(f.status).toBe('parsed');
    expect(f.stats).toEqual({ tables: 2, columns: 6, primaryKeys: 2, foreignKeys: 1 });
    expect(file('bad.sql', 'sql', 'source', 'SELECT 1').status).toBe('error');
  });
});

describe('XML, JSON and CSV data models', () => {
  it('parses XML tables with attributes, child elements and XSD', () => {
    const attrs = '<model><table name="orders"><column name="id" type="int" primaryKey="true" nullable="false"/><column name="cust" type="int" references="customers.id"/></table></model>';
    const s = extractSchema({ format: 'xml', content: attrs });
    expect(s?.tables[0]).toMatchObject({ name: 'orders', primaryKey: ['id'] });
    expect(s?.tables[0].columns[0]).toMatchObject({ dataType: 'int', nullable: false });
    expect(s?.foreignKeys).toMatchObject([{ fromTable: 'orders', fromColumn: 'cust', toTable: 'customers', toColumn: 'id' }]);
    const xsd = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="Customer"><xs:complexType><xs:sequence><xs:element name="Id" type="xs:int"/><xs:element name="Note" type="xs:string" minOccurs="0"/></xs:sequence></xs:complexType></xs:element></xs:schema>';
    const x = xmlSchema(xsd);
    expect(x?.tables[0].name).toBe('Customer');
    expect(x?.tables[0].columns.map((c) => [c.name, c.dataType, c.nullable])).toEqual([['Id', 'int', false], ['Note', 'string', true]]);
    expect(parseXml('<a><b></a>')).toBeNull();
    expect(file('m.xml', 'xml', 'target', '<root/>').status).toBe('error');
  });

  it('parses JSON schemas with foreign keys', () => {
    const json = JSON.stringify({ tables: [{ name: 'a', primaryKey: ['id'], columns: [{ name: 'id', type: 'int' }, { name: 'b_id', type: 'int', references: 'b.id' }] }, { name: 'b', columns: [{ name: 'id', type: 'int' }] }] });
    const f = file('s.json', 'json', 'source', json);
    expect(f.status).toBe('parsed');
    expect(f.stats).toEqual({ tables: 2, columns: 3, primaryKeys: 1, foreignKeys: 1 });
  });

  it('reads a CSV table list with a references column and asks for columns when unclear', () => {
    const csv = 'Table,Column,Data Type,Nullable,PK,References\nA,id,int,no,yes,\nA,b_id,int,yes,,B.id\nB,id,int,no,yes,\n';
    const f = file('cols.csv', 'csv', 'target', csv);
    expect(f.status).toBe('parsed');
    expect(f.stats).toEqual({ tables: 2, columns: 3, primaryKeys: 2, foreignKeys: 1 });
    expect(file('odd.csv', 'csv', 'source', 'x,y\n1,2\n').status).toBe('needs-config');
  });

  it('keeps syntax references as context, never as a data model', () => {
    const f = file('syntax.md', 'markdown', 'target-syntax', '# Functions\nFunctions: COALESCE, TRIM');
    expect(f.status).toBe('stored-only');
    expect(f.stats).toBeUndefined();
  });
});

describe('Excel', () => {
  function zip(entries: Record<string, string>): ArrayBuffer {
    const enc = new TextEncoder();
    const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
    for (const [name, text] of Object.entries(entries)) {
      const n = enc.encode(name); const d = enc.encode(text);
      const lh = new Uint8Array(30 + n.length); const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint32(18, d.length, true); lv.setUint32(22, d.length, true); lv.setUint16(26, n.length, true); lh.set(n, 30);
      const ch = new Uint8Array(46 + n.length); const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint32(20, d.length, true); cv.setUint32(24, d.length, true); cv.setUint16(28, n.length, true); cv.setUint32(42, offset, true); ch.set(n, 46);
      parts.push(lh, d); central.push(ch); offset += lh.length + d.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22); const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, central.length, true); ev.setUint16(10, central.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    const all = [...parts, ...central, eocd];
    const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
    let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
    return out.buffer;
  }

  it('reads sheets, shared strings and inline strings', async () => {
    const buf = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Cols" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Table</t></si><si><t>Column</t></si><si><t>Type</t></si><si><t>EMP</t></si><si><t>ID &amp; key</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>'
        + '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="inlineStr"><is><t>INT</t></is></c></row></sheetData></worksheet>',
    });
    const sheets = await readXlsx(buf);
    expect(sheets).toEqual([{ name: 'Cols', rows: [['Table', 'Column', 'Type'], ['EMP', 'ID & key', 'INT']] }]);
  });

  it('rejects a file that is not a zip package', async () => {
    await expect(readXlsx(new TextEncoder().encode('just text, not a workbook at all').buffer)).rejects.toThrow(/zip/i);
  });
});

describe('project model and mapping suggestions', () => {
  const project = { source: { name: 'Legacy HR', technology: 'Oracle' }, target: { name: 'Billing', technology: 'PostgreSQL' } };
  const files = [file('src.sql', 'sql', 'source', SRC_DDL), file('tgt.sql', 'sql', 'target', TGT_DDL)];
  const model = buildProjectModel(project, files);

  it('keeps source and target metadata separate and records keys', () => {
    expect(model.generic).toBe(true);
    expect(model.tables.filter((t) => t.system === 'CrisMac').map((t) => t.name).sort()).toEqual(['DEPT', 'EMP']);
    expect(model.tables.filter((t) => t.system === 'TRAQ').map((t) => t.name)).toEqual(['payee']);
    expect(model.tables.find((t) => t.name === 'EMP')?.primaryKey).toEqual(['EMP_ID']);
    expect(model.foreignKeys).toMatchObject([{ fromTable: 'EMP', toTable: 'DEPT', system: 'CrisMac' }]);
    expect(model.gaps?.some((g) => /mapping/i.test(g))).toBe(true);
  });

  it('suggests mappings from the two schemas alone (no mapping file)', () => {
    const a = analyseTable(model, 'payee');
    const email = a?.columns.find((c) => c.targetColumn === 'email');
    expect(email?.status).toBe('suggested');
    expect(email?.best).toMatchObject({ table: 'EMP', column: 'EMAIL', pool: 'source-schema' });
    const pay = a?.columns.find((c) => c.targetColumn === 'monthly_pay');
    expect(pay?.status).not.toBe('suggested'); // same numeric type but no name resemblance: no invented mapping
  });
});

describe('target syntax drives rule conversion', () => {
  const model = buildProjectModel({ source: { name: 'S', technology: '' }, target: { name: 'T', technology: 'PostgreSQL' } }, [file('src.sql', 'sql', 'source', SRC_DDL), file('tgt.sql', 'sql', 'target', TGT_DDL)]);
  const rule: ResolvedRule = {
    rule: { id: 'r1', label: 'pay', kind: 'sql', table: 'EMP', column: 'SALARY', logic: 'SALARY / 12', provenance: 'p.sql:1', refs: [], params: [], unsupported: [] },
    target: { crismacTable: 'EMP', crismacColumn: 'SALARY', status: 'documented', chosen: { table: 'payee', column: 'monthly_pay', dataType: 'numeric', basis: 'workbook' }, candidates: [], note: '' },
    refs: [],
  };
  const ctx = { syntaxNotes: '', excerpts: [] as string[], targetName: 'T', sourceName: 'S', hasSyntax: false, functions: null as Set<string> | null };
  const text = (i: ReturnType<typeof buildConversionInput>) => i?.prompt.messages.map((m) => m.content).join('\n') ?? '';

  it('says plainly when no syntax was provided', () => {
    expect(hasTargetSyntax('', [])).toBe(false);
    expect(text(buildConversionInput(model, [rule], ctx))).toContain('NO TARGET SYNTAX WAS PROVIDED');
  });

  it('uses notes and syntax files, including a function list, when provided', () => {
    const syn = file('fns.json', 'json', 'target-syntax', JSON.stringify({ functions: ['coalesce', { name: 'trim' }] }));
    const fns = allowedFunctions('Functions: ROUND', [syn]);
    expect(Array.from(fns ?? []).sort()).toEqual(['COALESCE', 'ROUND', 'TRIM']);
    expect(hasTargetSyntax('', [syn])).toBe(true);
    const input = buildConversionInput(model, [rule], { ...ctx, syntaxNotes: 'Functions: ROUND', hasSyntax: true, functions: fns, excerpts: ['ROUND(x, n) rounds'] });
    expect(text(input)).toContain('ALLOWED FUNCTIONS');
    expect(text(input)).toContain('ROUND(x, n) rounds');
  });

  it('drops invented columns and functions outside the supplied list', () => {
    const input = buildConversionInput(model, [rule], { ...ctx, hasSyntax: true, functions: new Set(['ROUND']) });
    if (!input) throw new Error('no input');
    const answer = (expression: string) => JSON.stringify({ rules: [{ id: 'r1', expression, explanation: 'x', confidence: 80 }] });
    expect(parseConversionOutput(input, answer('ROUND(payee.monthly_pay, 2)'))?.proposals).toHaveLength(1);
    expect(parseConversionOutput(input, answer('payee.bogus'))?.rejected[0].reason).toMatch(/not a column/);
    expect(parseConversionOutput(input, answer('FANCY(payee.monthly_pay)'))?.rejected[0].reason).toMatch(/function list/);
  });
});
