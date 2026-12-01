import Papa from 'papaparse';
import { config } from '@/config';
import { analyzeProcSql, type ProcFileInfo } from '@/domain/sqlParse';
import { PROCEDURE_RE } from '@/domain/ingest/analyzeFile';
import { looksLikeDdl } from '@/domain/ingest/ddl';
import { decodeBytes } from '@/domain/ingest/format';
import type { DdExport, ProcSource } from '@/types';
import type { ProjectFile } from '@/types/project';
import { loadActiveProject, onProjectDataInvalidated } from './projectData';

/*
 * Loads the sample stored-procedure SQL (and optional dd_export.csv files) that sit beside the workbook.
 * Used only by the mock services; a real backend would parse and serve these itself.
 */

interface Manifest { procedures: ProcFileInfo[] }

/** UTF-8 / UTF-16 text from bytes (shared with project uploads). */
export const decode = decodeBytes;

/** The dev server answers unknown paths with index.html (HTTP 200), so HTML counts as "not found". */
async function fetchText(url: string): Promise<string | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  const text = decode(await res.arrayBuffer());
  return /^\s*<(?:!doctype|html)/i.test(text) ? null : text;
}

const url = (...parts: string[]) => config.procSourcesBase + parts.map(encodeURIComponent).join('/');

let manifestCache: Promise<Manifest> | null = null;
function getManifest(): Promise<Manifest> {
  if (!manifestCache) {
    manifestCache = (async () => {
      const text = await fetchText(`${config.procSourcesBase}manifest.json`);
      if (!text) throw new Error(`Procedure manifest not found at ${config.procSourcesBase}manifest.json. Keep the "latest dd output" folder (with manifest.json) under public/data/.`);
      return JSON.parse(text) as Manifest;
    })().catch((e) => { manifestCache = null; throw e; });
  }
  return manifestCache;
}

let filesCache: Promise<{ info: ProcFileInfo; sql: string }[]> | null = null;
let sourcesCache: Promise<ProcSource[]> | null = null;
const ddCache = new Map<string, Promise<DdExport>>();
onProjectDataInvalidated(() => { filesCache = null; sourcesCache = null; ddCache.clear(); });

/** Uploaded SQL that is business logic (routines, DML), not pure DDL. Read as text, never executed. */
function projectSqlFiles(files: ProjectFile[]): { info: ProcFileInfo; sql: string }[] {
  return files
    .filter((f) => f.format === 'sql' && f.status === 'parsed' && (f.category === 'source' || f.category === 'business-rules') && !(looksLikeDdl(f.content) && !PROCEDURE_RE.test(f.content)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => ({ info: { name: f.name.replace(/\.[^.]+$/, ''), folder: '', file: f.name }, sql: f.content }));
}

/** Raw text of the active project's procedure files: the sample manifest for the CrisMAC -> TRAQ profile, else the uploaded SQL. */
export function getProcSourceFiles(): Promise<{ info: ProcFileInfo; sql: string }[]> {
  if (!filesCache) {
    filesCache = (async () => {
      const ctx = await loadActiveProject();
      if (ctx.project.profileId !== 'crismac-traq') return projectSqlFiles(ctx.files);
      const m = await getManifest();
      return Promise.all(m.procedures.map(async (p) => {
        const sql = await fetchText(url(p.folder, p.file));
        if (sql === null) throw new Error(`SQL file not found: ${p.folder}/${p.file}`);
        return { info: p, sql };
      }));
    })().catch((e) => { filesCache = null; throw e; });
  }
  return filesCache;
}

/** Parsed procedures in execution order. */
export function getProcSources(): Promise<ProcSource[]> {
  if (!sourcesCache) {
    sourcesCache = getProcSourceFiles()
      .then((files) => files.map((f) => analyzeProcSql(f.info, f.sql)).sort((a, b) => a.order - b.order))
      .catch((e) => { sourcesCache = null; throw e; });
  }
  return sourcesCache;
}

const FILE = 'dd_export.csv';
/** The per-procedure data-dictionary export, once saved as CSV beside its xlsx. Header layout is shown as found. */
export function getDdExport(name: string): Promise<DdExport> {
  let p = ddCache.get(name);
  if (!p) {
    p = (async () => {
      const ctx = await loadActiveProject();
      if (ctx.project.profileId !== 'crismac-traq') {
        return { available: false, file: '', header: [], rows: [], note: 'Not applicable: dd_export.csv is a CrisMAC → TRAQ sample artefact. Uploaded rule templates are listed in the project files.' };
      }
      const m = await getManifest();
      const entry = m.procedures.find((x) => x.name === name);
      if (!entry) throw new Error(`Unknown procedure ${name}`);
      const text = await fetchText(url(entry.folder, FILE));
      if (text === null) {
        return { available: false, file: `${entry.folder}/${FILE}`, header: [], rows: [], note: `${FILE} was not found. Save dd_export.xlsx as CSV (UTF-8) with this name in the same folder; the app does not read .xlsx.` };
      }
      const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: true });
      const rows = parsed.data;
      return { available: true, file: `${entry.folder}/${FILE}`, header: rows[0] ?? [], rows: rows.slice(1), note: 'Shown exactly as exported; the first row is treated as the header.' };
    })();
    ddCache.set(name, p);
    p.catch(() => ddCache.delete(name));
  }
  return p;
}
