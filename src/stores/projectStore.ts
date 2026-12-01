import { create } from 'zustand';
import { getActiveProjectId, setActiveProjectId } from '@/services/activeProject';
import { invalidateProjectData, SAMPLE_PROJECT } from '@/services/projectData';
import { findDuplicate, readProjectFiles, reprocess } from '@/services/projectFiles';
import { projectsClient } from '@/services/projectsClient';
import { SAMPLE_PROJECT_ID, type FileCategory, type ProjectFile, type ProjectInput, type ProjectSummary, type TabularConfig } from '@/types/project';

const sampleSummary: ProjectSummary = { ...SAMPLE_PROJECT, files: [], builtIn: true };

export interface UploadOutcome { name: string; ok: boolean; message: string }

interface ProjectState {
  projects: ProjectSummary[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  activeId: string;
  load: () => Promise<void>;
  create: (input: ProjectInput) => Promise<string | null>;
  /** Create a project and save the already-parsed files in one go. The project is kept even if some files fail to save (listed in `failed`). */
  createWithFiles: (input: ProjectInput, files: ProjectFile[]) => Promise<{ id: string | null; failed: UploadOutcome[] }>;
  update: (id: string, input: ProjectInput) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  /** Make a project the active one. Reloads the page so every cache and store starts clean for it. */
  activate: (id: string, path?: string) => void;
  upload: (id: string, files: File[], category: FileCategory, opts?: { replace?: boolean; replaceId?: string }) => Promise<UploadOutcome[]>;
  setCategory: (id: string, fileId: string, category: FileCategory) => Promise<string | null>;
  configure: (id: string, fileId: string, config: TabularConfig) => Promise<string | null>;
  reprocessFile: (id: string, fileId: string) => Promise<string | null>;
  removeFile: (id: string, fileId: string) => Promise<boolean>;
}

const replaceOne = (list: ProjectSummary[], next: ProjectSummary) => list.map((p) => (p.id === next.id ? next : p));

export const useProjectStore = create<ProjectState>()((set, get) => {
  /** Load one project's full files (with content), apply `fn`, save, and refresh that project's summary. */
  async function mutateFile(id: string, fileId: string, fn: (f: ProjectFile) => ProjectFile): Promise<string | null> {
    const bundle = await projectsClient.bundle(id);
    const file = bundle.data?.files.find((f) => f.id === fileId);
    if (!bundle.data || !file) return bundle.error?.message ?? 'File not found.';
    const saved = await projectsClient.saveFile(id, fn(file));
    if (!saved.data) return saved.error?.message ?? 'Could not save the file.';
    await get().load();
    if (id === getActiveProjectId()) invalidateProjectData();
    return null;
  }

  return {
    projects: [sampleSummary], status: 'idle', error: null, activeId: getActiveProjectId(),

    async load() {
      set({ status: 'loading', error: null });
      const r = await projectsClient.list();
      if (!r.data) { set({ status: 'error', error: r.error?.message ?? 'Could not load projects.', projects: [sampleSummary] }); return; }
      set({ status: 'ready', projects: [sampleSummary, ...r.data] });
    },

    async create(input) {
      const r = await projectsClient.create(input);
      if (!r.data) { set({ error: r.error?.message ?? 'Could not create the project.' }); return null; }
      set({ error: null, projects: [get().projects[0], r.data, ...get().projects.slice(1)] });
      return r.data.id;
    },

    async createWithFiles(input, files) {
      const id = await get().create(input);
      if (!id) return { id: null, failed: [] };
      const failed: UploadOutcome[] = [];
      for (const f of files) {
        const r = await projectsClient.saveFile(id, f);
        if (!r.data) failed.push({ name: f.name, ok: false, message: r.error?.message ?? 'Upload failed.' });
      }
      await get().load();
      return { id, failed };
    },

    async update(id, input) {
      const r = await projectsClient.update(id, input);
      if (!r.data) { set({ error: r.error?.message ?? 'Could not save the project.' }); return false; }
      set({ error: null, projects: replaceOne(get().projects, r.data) });
      if (id === getActiveProjectId()) invalidateProjectData();
      return true;
    },

    async remove(id) {
      if (id === SAMPLE_PROJECT_ID) return false;
      const r = await projectsClient.remove(id);
      if (!r.data) { set({ error: r.error?.message ?? 'Could not delete the project.' }); return false; }
      set({ error: null, projects: get().projects.filter((p) => p.id !== id) });
      if (id === getActiveProjectId()) { setActiveProjectId(SAMPLE_PROJECT_ID); window.location.reload(); }
      return true;
    },

    activate(id, path = '') {
      if (id === getActiveProjectId() && !path) return;
      setActiveProjectId(id);
      window.location.assign(`${import.meta.env.BASE_URL}${path}`);
    },

    async upload(id, files, category, opts) {
      const out: UploadOutcome[] = [];
      for (const file of files) {
        try {
          const current = get().projects.find((p) => p.id === id)?.files ?? [];
          const target = opts?.replaceId ? current.find((f) => f.id === opts.replaceId) : undefined;
          const keepId = target?.id ?? (opts?.replace ? findDuplicate(current, file.name, '').sameName?.id : undefined);
          // One upload can yield several files (each Excel sheet is its own file).
          for (const pf of await readProjectFiles(file, target?.category ?? category, keepId)) {
            const others = current.filter((f) => f.id !== pf.id);
            const check = findDuplicate(others, pf.name, pf.hash);
            if (check.sameContent) { out.push({ name: pf.name, ok: false, message: `Same content as "${check.sameContent.name}"; not added.` }); continue; }
            if (check.sameName) { out.push({ name: pf.name, ok: false, message: 'A file with this name exists. Use Replace on that file to overwrite it.' }); continue; }
            const r = await projectsClient.saveFile(id, pf);
            out.push(r.data ? { name: pf.name, ok: pf.status !== 'error', message: pf.note } : { name: pf.name, ok: false, message: r.error?.message ?? 'Upload failed.' });
          }
        } catch (e) {
          out.push({ name: file.name, ok: false, message: e instanceof Error ? e.message : 'Could not read the file.' });
        }
      }
      await get().load();
      if (out.some((o) => o.ok) && id === getActiveProjectId()) invalidateProjectData();
      return out;
    },

    setCategory: (id, fileId, category) => mutateFile(id, fileId, (f) => reprocess(f, { category })),
    configure: (id, fileId, config) => mutateFile(id, fileId, (f) => reprocess(f, { config })),
    reprocessFile: (id, fileId) => mutateFile(id, fileId, (f) => reprocess(f, {})),

    async removeFile(id, fileId) {
      const r = await projectsClient.removeFile(id, fileId);
      if (!r.data) { set({ error: r.error?.message ?? 'Could not delete the file.' }); return false; }
      await get().load();
      if (id === getActiveProjectId()) invalidateProjectData();
      return true;
    },
  };
});
