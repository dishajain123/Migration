import type { FileFormat } from '@/types/project';

/** Text from bytes: UTF-16 (BOM or NUL-interleaved) or UTF-8 (BOM stripped), as SSMS and Excel save files. */
export function decodeBytes(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length > 3 && b[1] === 0 && b[3] === 0) return new TextDecoder('utf-16le').decode(b);
  return new TextDecoder('utf-8').decode(b).replace(/^﻿/, '');
}

const BY_EXT: Record<string, FileFormat> = {
  csv: 'csv', tsv: 'tsv', tab: 'tsv', sql: 'sql', ddl: 'sql', prc: 'sql', json: 'json', xml: 'xml', yaml: 'yaml', yml: 'yaml',
  txt: 'text', log: 'text', md: 'markdown', markdown: 'markdown', xlsx: 'xlsx', xlsm: 'xlsx', xls: 'xlsx', pdf: 'pdf',
};

export function detectFormat(fileName: string): FileFormat {
  const ext = /\.([A-Za-z0-9]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? '';
  return BY_EXT[ext] ?? 'unknown';
}

/** Formats stored as base64 because they are not text. They are kept for traceability but not read here. */
export const BINARY_FORMATS: ReadonlySet<FileFormat> = new Set<FileFormat>(['xlsx', 'pdf']);

export function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Cheap content hash (cyrb53). Used to spot duplicate uploads, not for security. */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
