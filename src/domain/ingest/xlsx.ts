import { decodeEntities } from './xml';

// Minimal .xlsx reader: unzips the package (stored or deflate entries) and turns each worksheet into rows of text.
// Nothing is executed; formulas are read as their cached values. Dates arrive as Excel serial numbers (not converted).

export interface SheetData { name: string; rows: string[][] }

interface ZipEntry { name: string; method: number; compSize: number; offset: number }

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function zipEntries(b: Uint8Array): Map<string, ZipEntry> {
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a zip package (is this a real .xlsx file?).');
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  const out = new Map<string, ZipEntry>();
  for (let i = 0; i < count; i++) {
    if (u32(b, p) !== 0x02014b50) throw new Error('The zip directory is damaged.');
    const nameLen = u16(b, p + 28); const extraLen = u16(b, p + 30); const commentLen = u16(b, p + 32);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    out.set(name, { name, method: u16(b, p + 10), compSize: u32(b, p + 20), offset: u32(b, p + 42) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unzip .xlsx files. Save the sheets as CSV instead.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function entryText(b: Uint8Array, e: ZipEntry): Promise<string> {
  const nameLen = u16(b, e.offset + 26); const extraLen = u16(b, e.offset + 28);
  const start = e.offset + 30 + nameLen + extraLen;
  const raw = b.subarray(start, start + e.compSize);
  if (e.method === 0) return new TextDecoder().decode(raw);
  if (e.method === 8) return new TextDecoder().decode(await inflateRaw(raw));
  throw new Error(`Unsupported zip compression (method ${e.method}).`);
}

const attrsOf = (s: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
};
const textOf = (xml: string) => Array.from(xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (m) => decodeEntities(m[1])).join('');

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[^A-Za-z]/g, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  let nextRow = 0;
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const ra = attrsOf(rm[1]);
    const r = ra.r ? Number(ra.r) - 1 : nextRow;
    nextRow = r + 1;
    const row: string[] = rows[r] ?? [];
    let nextCol = 0;
    for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ca = attrsOf(cm[1]);
      const c = ca.r ? colIndex(ca.r) : nextCol;
      nextCol = c + 1;
      const body = cm[2] ?? '';
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (ca.t === 's') value = v !== undefined ? (shared[Number(v)] ?? '') : '';
      else if (ca.t === 'inlineStr') value = textOf(body);
      else if (ca.t === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else value = v !== undefined ? decodeEntities(v) : '';
      row[c] = value;
    }
    rows[r] = Array.from(row, (x) => x ?? '');
  }
  return Array.from(rows, (r) => r ?? []);
}

/** Every worksheet of an .xlsx file as rows of text (empty sheets are returned with no rows). */
export async function readXlsx(buf: ArrayBuffer): Promise<SheetData[]> {
  const b = new Uint8Array(buf);
  const entries = zipEntries(b);
  const get = async (name: string): Promise<string | null> => { const e = entries.get(name); return e ? entryText(b, e) : null; };
  const wb = await get('xl/workbook.xml');
  if (!wb) throw new Error('No workbook found inside the file (is this a real .xlsx?).');
  const rels = (await get('xl/_rels/workbook.xml.rels')) ?? '';
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) { const a = attrsOf(m[1]); if (a.Id && a.Target) target.set(a.Id, a.Target); }
  const ss = await get('xl/sharedStrings.xml');
  const shared = ss ? Array.from(ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g), (m) => textOf(m[1])) : [];
  const sheets: SheetData[] = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = attrsOf(m[1]);
    const rid = a['r:id'] ?? a.id;
    const t = rid ? target.get(rid) : undefined;
    const path = t ? (t.startsWith('/') ? t.slice(1) : `xl/${t}`) : '';
    const xml = path ? await get(path) : null;
    sheets.push({ name: a.name ?? `Sheet${sheets.length + 1}`, rows: xml ? sheetRows(xml, shared) : [] });
  }
  return sheets;
}
