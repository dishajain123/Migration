import { useEffect, useState } from 'react';
import { loadActiveProject, SAMPLE_PROJECT } from '@/services/projectData';
import type { MigrationProject } from '@/types/project';

export interface ActiveProjectInfo { project: MigrationProject; builtIn: boolean; sourceName: string; targetName: string; loaded: boolean }

/** The active project's configuration (system names etc.) for labels. Falls back to the sample while loading or if it cannot be loaded. */
export function useActiveProject(): ActiveProjectInfo {
  const [state, setState] = useState<{ project: MigrationProject; builtIn: boolean; loaded: boolean }>({ project: SAMPLE_PROJECT, builtIn: true, loaded: false });
  useEffect(() => {
    let alive = true;
    loadActiveProject().then((c) => { if (alive) setState({ project: c.project, builtIn: c.builtIn, loaded: true }); }).catch(() => { if (alive) setState((s) => ({ ...s, loaded: true })); });
    return () => { alive = false; };
  }, []);
  return { ...state, sourceName: state.project.source.name, targetName: state.project.target.name };
}
