import { SAMPLE_PROJECT_ID } from '@/types/project';

/*
 * The active migration project is chosen before the app loads data. Switching reloads the page, so every module-level
 * cache and persisted store starts clean for the new project: that is what keeps projects isolated from each other.
 */
const KEY = 'migration-active-project';

export function getActiveProjectId(): string {
  try { return (typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || SAMPLE_PROJECT_ID; } catch { return SAMPLE_PROJECT_ID; }
}

export function setActiveProjectId(id: string): void {
  try { localStorage.setItem(KEY, id); } catch { /* storage unavailable: the sample project stays active */ }
}

export const isSampleProject = (id: string = getActiveProjectId()) => id === SAMPLE_PROJECT_ID;

/** Browser-storage key for per-project state. The sample project keeps the original key so existing data survives. */
export function scopedKey(base: string): string {
  const id = getActiveProjectId();
  return id === SAMPLE_PROJECT_ID ? base : `${base}::${id}`;
}
