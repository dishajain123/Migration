import { analyzeFile } from '@/domain/ingest/analyzeFile';
import { BINARY_FORMATS, decodeBytes, detectFormat, hashText, toBase64 } from '@/domain/ingest/format';
import type { FileCategory, ProjectFile, ProjectFileMeta, TabularConfig } from '@/types/project';

/** Browser File -> ProjectFile with its parse outcome. The only place that touches the File API for project uploads. */
export async function readProjectFile(file: File, category: FileCategory, keepId?: string): Promise<ProjectFile> {
  const format = detectFormat(file.name);
  const buf = await file.arrayBuffer();
  const binary = BINARY_FORMATS.has(format) || looksBinary(buf, format);
  const content = binary ? toBase64(buf) : decodeBytes(buf);
  const analysis = analyzeFile({ format, category, content, binary });
  return {
    id: keepId ?? crypto.randomUUID(), name: file.name, size: file.size, category, format, hash: hashText(content), uploadedAt: new Date().toISOString(),
    binary, ...analysis, content,
  };
}

/** Text formats with NUL bytes are really binary (and would corrupt as text). Unknown formats are checked by content. */
function looksBinary(buf: ArrayBuffer, format: string): boolean {
  if (format !== 'unknown') return false;
  const b = new Uint8Array(buf.slice(0, 4096));
  if (b[0] === 0xff && b[1] === 0xfe) return false; // UTF-16 BOM
  return b.includes(0);
}

/** Re-run parsing after a category or column-configuration change. The original content is untouched. */
export function reprocess(f: ProjectFile, patch: { category?: FileCategory; config?: TabularConfig | null }): ProjectFile {
  const category = patch.category ?? f.category;
  const config = patch.config === null ? undefined : (patch.config ?? (patch.category ? undefined : f.config));
  const analysis = analyzeFile({ format: f.format, category, content: f.content, binary: f.binary, config });
  return { ...f, category, ...analysis, config: analysis.config };
}

export interface DuplicateCheck { sameContent?: ProjectFileMeta; sameName?: ProjectFileMeta }

export function findDuplicate(existing: ProjectFileMeta[], name: string, hash: string): DuplicateCheck {
  return { sameContent: existing.find((f) => f.hash === hash), sameName: existing.find((f) => f.name === name) };
}

/** A starting category from the file name and type. The user can always change it. */
export function suggestCategory(name: string): FileCategory {
  const n = name.toLowerCase();
  const format = detectFormat(name);
  if (/(^|[^a-z])(map|mapping|s2t|stm)([^a-z]|$)/.test(n)) return 'mapping';
  if (/template|output_?format|export/.test(n)) return 'output-template';
  if (/rule|logic|derivation/.test(n)) return 'business-rules';
  if (/sample|data_?extract/.test(n)) return 'sample-data';
  if (/source|src|legacy/.test(n)) return 'source';
  if (/target|tgt|dest/.test(n)) return 'target';
  if (format === 'markdown' || format === 'text' || format === 'pdf') return 'documentation';
  if (format === 'sql') return 'business-rules';
  return 'context';
}
