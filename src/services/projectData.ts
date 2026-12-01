import { setPromptSystems } from '@/domain/aiPrompts';
import { SAMPLE_PROJECT_ID, type MigrationProject, type ProjectFile } from '@/types/project';
import { getActiveProjectId } from './activeProject';
import { projectsClient } from './projectsClient';

/** The bundled CrisMAC -> TRAQ sample, presented as a project. Its data comes from the workbook CSV and sample SQL in public/data. */
export const SAMPLE_PROJECT: MigrationProject = {
  id: SAMPLE_PROJECT_ID, name: 'CrisMAC → TRAQ (sample)', profileId: 'crismac-traq',
  description: 'Bundled sample migration: the CrisMac_to_TRAQ workbook, 14 sample procedures and the TRAQ rule templates.',
  source: { name: 'CrisMAC', technology: 'SQL Server' }, target: { name: 'TRAQ', technology: 'Oracle' },
  objectives: 'Migrate CrisMAC tables up to FCT_PRODUCT_MASTER and their business logic to TRAQ.', targetSyntaxNotes: 'TRAQ Derived Attribute rule-engine syntax (see the CrisMAC → TRAQ profile).',
  allowAiContext: false, createdAt: '2024-01-01T00:00:00.000Z', updatedAt: '2024-01-01T00:00:00.000Z', revision: 1,
};

export interface ProjectContext { project: MigrationProject; files: ProjectFile[]; builtIn: boolean }

let cache: Promise<ProjectContext> | null = null;
let cachedId: string | null = null;

/** Active project plus its uploaded files (original content). Cached per page load; `invalidateProjectData` clears it. */
export function loadActiveProject(): Promise<ProjectContext> {
  const id = getActiveProjectId();
  if (cache && cachedId === id) return cache;
  cachedId = id;
  cache = (id === SAMPLE_PROJECT_ID
    ? Promise.resolve<ProjectContext>({ project: SAMPLE_PROJECT, files: [], builtIn: true })
    : projectsClient.bundle(id).then((r) => {
      if (!r.data) throw new Error(r.error?.code === 'NOT_FOUND' ? 'The active project no longer exists. Open Projects and pick another.' : (r.error?.message ?? 'Could not load the project.'));
      return { project: r.data.project, files: r.data.files, builtIn: false };
    })
  ).then((ctx) => { setPromptSystems({ source: ctx.project.source.name, target: ctx.project.target.name }); return ctx; })
    .catch((e) => { cache = null; throw e; });
  return cache;
}

const listeners = new Set<() => void>();
/** Services register their caches here; call after any file or configuration change so the next read rebuilds. */
export function onProjectDataInvalidated(fn: () => void): void { listeners.add(fn); }
export function invalidateProjectData(): void {
  cache = null;
  listeners.forEach((fn) => fn());
}
