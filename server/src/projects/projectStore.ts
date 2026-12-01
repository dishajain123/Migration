import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FILE_CATEGORIES, type FileCategory, type MigrationProject, type ProfileId, type ProjectFile, type ProjectFileMeta, type ProjectInput, type ProjectSummary, type SystemSpec } from '../../../src/types/project';
import { GatewayError } from '../providers/types';

export const MAX_PROJECTS_PER_USER = 50;
export const MAX_FILES_PER_PROJECT = 200;
export const MAX_FILE_CONTENT = 12_000_000;

interface StoredProject { project: MigrationProject; files: ProjectFile[] }

const bad = (m: string, status = 400) => new GatewayError('BAD_REQUEST', m, status);
const text = (v: unknown, what: string, max: number, required = false): string => {
  if (v === undefined || v === null || v === '') { if (required) throw bad(`${what} is required.`); return ''; }
  if (typeof v !== 'string' || v.length > max) throw bad(`${what} must be text of at most ${max} characters.`);
  if (required && !v.trim()) throw bad(`${what} is required.`);
  return v.trim();
};
const system = (v: unknown, what: string): SystemSpec => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { name: text(o.name, `${what} name`, 120, true), technology: text(o.technology, `${what} technology`, 120) };
};
const profile = (v: unknown): ProfileId => {
  if (v === undefined) return 'generic';
  if (v !== 'generic' && v !== 'crismac-traq') throw bad('Unknown profile.');
  return v;
};

/** Validates a create/update body. `partial` keeps only the fields that were sent. */
export function parseProjectInput(b: Record<string, unknown>): ProjectInput {
  return {
    name: text(b.name, 'Project name', 120, true), description: text(b.description, 'Description', 2000),
    profileId: profile(b.profileId), source: system(b.source, 'Source system'), target: system(b.target, 'Target system'),
    objectives: text(b.objectives, 'Objectives', 8000), targetSyntaxNotes: text(b.targetSyntaxNotes, 'Target syntax notes', 8000),
    allowAiContext: b.allowAiContext === true,
  };
}

export function parseProjectFile(b: Record<string, unknown>): ProjectFile {
  const name = text(b.name, 'File name', 255, true).replace(/[\\/]/g, '_');
  if (!(FILE_CATEGORIES as readonly string[]).includes(b.category as string)) throw bad('Unknown file category.');
  const content = typeof b.content === 'string' ? b.content : '';
  if (content.length > MAX_FILE_CONTENT) throw bad(`File is too large (limit ${Math.round(MAX_FILE_CONTENT / 1_000_000)} MB after encoding).`, 413);
  const status = b.status;
  if (status !== 'parsed' && status !== 'needs-config' && status !== 'stored-only' && status !== 'error') throw bad('Unknown file status.');
  const cfg = b.config;
  let config: ProjectFile['config'];
  if (cfg !== undefined) {
    const c = (cfg && typeof cfg === 'object' ? cfg : {}) as Record<string, unknown>;
    const cols = (c.columns && typeof c.columns === 'object' ? c.columns : {}) as Record<string, unknown>;
    if (c.purpose !== 'schema' && c.purpose !== 'mapping' && c.purpose !== 'rules') throw bad('Unknown table purpose.');
    if (typeof c.headerRow !== 'number' || c.headerRow < 0 || c.headerRow > 1000) throw bad('Invalid header row.');
    config = { purpose: c.purpose, headerRow: Math.floor(c.headerRow), columns: Object.fromEntries(Object.entries(cols).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k.slice(0, 40), (v as string).slice(0, 200)])) };
  }
  const st = b.stats;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const stats = st && typeof st === 'object' ? { tables: num((st as Record<string, unknown>).tables), columns: num((st as Record<string, unknown>).columns), primaryKeys: num((st as Record<string, unknown>).primaryKeys), foreignKeys: num((st as Record<string, unknown>).foreignKeys) } : undefined;
  return {
    ...(stats ? { stats } : {}),
    id: typeof b.id === 'string' && /^[\w-]{1,80}$/.test(b.id) ? b.id : randomUUID(), name, size: typeof b.size === 'number' ? b.size : content.length,
    category: b.category as FileCategory, format: typeof b.format === 'string' ? (b.format as ProjectFile['format']) : 'unknown', hash: text(b.hash, 'hash', 40),
    uploadedAt: typeof b.uploadedAt === 'string' && !Number.isNaN(Date.parse(b.uploadedAt)) ? b.uploadedAt : new Date().toISOString(),
    status, note: text(b.note, 'note', 1000), binary: b.binary === true, ...(config ? { config } : {}), content,
  };
}

/**
 * Per-user, per-project storage: one JSON file per project under `<dir>/<user>/`, holding the project record and its
 * uploaded files (original content, for traceability). Uploaded content is stored as data only: it is never executed.
 * `dir = null` keeps everything in memory (tests).
 */
export class ProjectStore {
  private mem = new Map<string, Map<string, StoredProject>>();

  constructor(private readonly dir: string | null) {}

  private userDir(uid: string): string | null {
    return this.dir ? join(this.dir, uid.replace(/[^A-Za-z0-9._@+-]/g, '_')) : null;
  }

  private all(uid: string): Map<string, StoredProject> {
    let m = this.mem.get(uid);
    if (m) return m;
    m = new Map();
    const d = this.userDir(uid);
    if (d && existsSync(d)) {
      for (const f of readdirSync(d)) {
        if (!f.endsWith('.json')) continue;
        try {
          const sp = JSON.parse(readFileSync(join(d, f), 'utf8')) as StoredProject;
          if (sp.project?.id) m.set(sp.project.id, sp);
        } catch { /* unreadable file: skip, never crash the gateway */ }
      }
    }
    this.mem.set(uid, m);
    return m;
  }

  private persist(uid: string, sp: StoredProject) {
    const d = this.userDir(uid);
    if (!d) return;
    mkdirSync(d, { recursive: true });
    const file = join(d, `${sp.project.id}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify(sp));
    renameSync(`${file}.tmp`, file);
  }

  private get(uid: string, id: string): StoredProject {
    const sp = this.all(uid).get(id);
    if (!sp) throw new GatewayError('NOT_FOUND', 'Project not found.', 404);
    return sp;
  }

  private touch(uid: string, sp: StoredProject) {
    sp.project.updatedAt = new Date().toISOString();
    sp.project.revision += 1;
    this.persist(uid, sp);
  }

  private static summary(sp: StoredProject): ProjectSummary {
    return { ...sp.project, files: sp.files.map(({ content: _c, ...meta }): ProjectFileMeta => meta), builtIn: false };
  }

  list(uid: string): ProjectSummary[] {
    return [...this.all(uid).values()].map(ProjectStore.summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  summary(uid: string, id: string): ProjectSummary { return ProjectStore.summary(this.get(uid, id)); }

  bundle(uid: string, id: string): { project: MigrationProject; files: ProjectFile[] } {
    const sp = this.get(uid, id);
    return { project: sp.project, files: sp.files };
  }

  create(uid: string, input: ProjectInput): ProjectSummary {
    const all = this.all(uid);
    if (all.size >= MAX_PROJECTS_PER_USER) throw bad('Too many projects; delete one first.', 409);
    const now = new Date().toISOString();
    const project: MigrationProject = {
      id: randomUUID(), name: input.name, description: input.description ?? '', profileId: input.profileId ?? 'generic', source: input.source, target: input.target,
      objectives: input.objectives ?? '', targetSyntaxNotes: input.targetSyntaxNotes ?? '', allowAiContext: input.allowAiContext ?? false, createdAt: now, updatedAt: now, revision: 1,
    };
    const sp: StoredProject = { project, files: [] };
    all.set(project.id, sp);
    this.persist(uid, sp);
    return ProjectStore.summary(sp);
  }

  update(uid: string, id: string, input: ProjectInput): ProjectSummary {
    const sp = this.get(uid, id);
    sp.project = { ...sp.project, ...input, profileId: sp.project.profileId, description: input.description ?? '', objectives: input.objectives ?? '', targetSyntaxNotes: input.targetSyntaxNotes ?? '', allowAiContext: input.allowAiContext ?? false };
    this.touch(uid, sp);
    return ProjectStore.summary(sp);
  }

  remove(uid: string, id: string): boolean {
    const all = this.all(uid);
    if (!all.delete(id)) return false;
    const d = this.userDir(uid);
    if (d) rmSync(join(d, `${id}.json`), { force: true });
    return true;
  }

  /** Add a file, or replace the one with the same id. A different file with the same name is rejected (the UI offers replace). */
  upsertFile(uid: string, id: string, file: ProjectFile): ProjectFileMeta {
    const sp = this.get(uid, id);
    const i = sp.files.findIndex((f) => f.id === file.id);
    if (i < 0 && sp.files.length >= MAX_FILES_PER_PROJECT) throw bad('Too many files in this project.', 409);
    if (sp.files.some((f) => f.id !== file.id && f.name === file.name)) throw bad(`A file named "${file.name}" already exists in this project. Replace or delete it first.`, 409);
    if (i >= 0) sp.files[i] = file; else sp.files.push(file);
    this.touch(uid, sp);
    const { content: _c, ...meta } = file;
    return meta;
  }

  getFile(uid: string, id: string, fileId: string): ProjectFile {
    const f = this.get(uid, id).files.find((x) => x.id === fileId);
    if (!f) throw new GatewayError('NOT_FOUND', 'File not found.', 404);
    return f;
  }

  removeFile(uid: string, id: string, fileId: string): boolean {
    const sp = this.get(uid, id);
    const n = sp.files.length;
    sp.files = sp.files.filter((f) => f.id !== fileId);
    if (sp.files.length === n) return false;
    this.touch(uid, sp);
    return true;
  }
}
