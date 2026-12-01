import Papa from 'papaparse';
import { analyzeFile } from '@/domain/ingest/analyzeFile';
import { BINARY_FORMATS, decodeBytes, detectFormat, hashText, toBase64 } from '@/domain/ingest/format';
import { readXlsx } from '@/domain/ingest/xlsx';
import type { FileCategory, ProjectFile, ProjectFileMeta, TabularConfig } from '@/types/project';

/** Text formats with NUL bytes are really binary (and would corrupt as text). Unknown formats are checked by content. */
function looksBinary(buf: ArrayBuffer, format: string): boolean {
  if (format !== 'unknown') return false;
  const b = new Uint8Array(buf.slice(0, 4096));
  if (b[0] === 0xff && b[1] === 0xfe) return false; // UTF-16 BOM
  return b.includes(0);
}

function build(name: string, size: number, format: ProjectFile['format'], category: FileCategory, content: string, binary: boolean, id?: string): ProjectFile {
  const analysis = analyzeFile({ format, category, content, binary });
  return { id: id ?? crypto.randomUUID(), name, size, category, format, hash: hashText(content), uploadedAt: new Date().toISOString(), binary, ...analysis, content };
}

/**
 * Browser File -> one or more ProjectFiles with their parse outcome. The only place that touches the File API for project uploads.
 * An Excel workbook becomes one CSV file per non-empty sheet, named "book.xlsx [Sheet]", so each sheet is parsed, previewed and
 * traced on its own. `keepId` (replace) only applies when the upload yields a single file.
 */
export async function readProjectFiles(file: File, category: FileCategory, keepId?: string): Promise<ProjectFile[]> {
  const format = detectFormat(file.name);
  const buf = await file.arrayBuffer();
  if (format === 'xlsx') {
    try {
      const sheets = (await readXlsx(buf)).filter((s) => s.rows.some((r) => r.some((c) => c.trim())));
      if (sheets.length === 0) return [{ ...build(file.name, file.size, 'xlsx', category, '', false, keepId), status: 'error', note: 'The workbook has no sheets with data.' }];
      return sheets.map((s, i) => {
        const csv = Papa.unparse(s.rows);
        return build(`${file.name} [${s.name}]`, csv.length, 'csv', category, csv, false, i === 0 ? keepId : undefined);
      });
    } catch (e) {
      return [{ ...build(file.name, file.size, 'xlsx', category, '', false, keepId), status: 'error', note: e instanceof Error ? e.message : 'The workbook could not be read.' }];
    }
  }
  const binary = BINARY_FORMATS.has(format) || looksBinary(buf, format);
  return [build(file.name, file.size, format, category, binary ? toBase64(buf) : decodeBytes(buf), binary, keepId)];
}

/** Re-run parsing after a category or column-configuration change. The original content is untouched. */
export function reprocess(f: ProjectFile, patch: { category?: FileCategory; config?: TabularConfig | null }): ProjectFile {
  const category = patch.category ?? f.category;
  const config = patch.config === null ? undefined : (patch.config ?? (patch.category ? undefined : f.config));
  const analysis = analyzeFile({ format: f.format, category, content: f.content, binary: f.binary, config });
  return { ...f, category, ...analysis, config: analysis.config, stats: analysis.stats };
}

export interface DuplicateCheck { sameContent?: ProjectFileMeta; sameName?: ProjectFileMeta }

export function findDuplicate(existing: ProjectFileMeta[], name: string, hash: string): DuplicateCheck {
  return { sameContent: hash ? existing.find((f) => f.hash === hash) : undefined, sameName: existing.find((f) => f.name === name) };
}

/** A starting category from the file name and type. The user can always change it. */
export function suggestCategory(name: string): FileCategory {
  const n = name.toLowerCase();
  const format = detectFormat(name);
  if (/(^|[^a-z])(map|mapping|s2t|stm)([^a-z]|$)/.test(n)) return 'mapping';
  if (/template|output_?format|export/.test(n)) return 'output-template';
  if (/syntax|dsl|grammar|function_?list/.test(n)) return 'target-syntax';
  if (/rule|logic|derivation/.test(n)) return 'business-rules';
  if (/sample|data_?extract/.test(n)) return 'sample-data';
  if (/source|src|legacy/.test(n)) return 'source';
  if (/target|tgt|dest/.test(n)) return 'target';
  if (format === 'markdown' || format === 'text' || format === 'pdf') return 'documentation';
  if (format === 'sql') return 'business-rules';
  return 'context';
}
