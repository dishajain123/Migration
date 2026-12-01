import type { ProjectFileMeta, ProjectSummary } from '@/types/project';

export type StepState = 'done' | 'ready' | 'blocked' | 'attention';
export interface WorkflowStep { id: string; label: string; state: StepState; detail: string; route?: string }

export interface ModelFacts {
  sourceTables: number;
  targetTables: number;
  mappings: number;
  procedures: number;
  rules: number;
}

const count = (files: ProjectFileMeta[], status: ProjectFileMeta['status']) => files.filter((f) => f.status === status).length;

/**
 * Where a project stands in the migration workflow. States come from what exists (files, parsed metadata); stages that
 * depend on a person's decisions (review, validate, export) are only ever "ready" or "blocked", never claimed as done here.
 */
export function workflowSteps(p: ProjectSummary, facts: ModelFacts | null): WorkflowStep[] {
  const configured = !!p.name.trim() && !!p.source.name.trim() && !!p.target.name.trim();
  const unreadable = count(p.files, 'needs-config') + count(p.files, 'error');
  const parsed = count(p.files, 'parsed');
  const hasModels = !!facts && facts.sourceTables > 0 && facts.targetTables > 0;
  const hasLogic = !!facts && (facts.procedures > 0 || facts.rules > 0);
  const hasMappings = !!facts && facts.mappings > 0;
  const needFiles = p.files.length === 0;
  const stage = (ok: boolean): StepState => (ok ? 'ready' : 'blocked');
  return [
    { id: 'configure', label: 'Configure source and target', state: configured ? 'done' : 'attention', detail: configured ? `${p.source.name} → ${p.target.name}` : 'Name the source and target systems.' },
    { id: 'upload', label: 'Upload files', state: needFiles ? 'attention' : 'done', detail: needFiles ? 'Upload at least a source and a target data model.' : `${p.files.length} file(s)` },
    { id: 'parse', label: 'Parse and normalise', state: needFiles ? 'blocked' : unreadable ? 'attention' : 'done', detail: needFiles ? 'Nothing to parse yet.' : unreadable ? `${unreadable} file(s) need a column choice or have errors.` : `${parsed} parsed, ${p.files.length - parsed} kept as context.` },
    { id: 'models', label: 'Analyse data models', state: hasModels ? 'ready' : 'blocked', detail: facts ? `${facts.sourceTables} source / ${facts.targetTables} target tables` : 'Make this the active project to analyse it.', route: '/data-model' },
    { id: 'logic', label: 'Analyse dependencies and logic', state: hasLogic || hasMappings ? 'ready' : 'blocked', detail: facts ? `${facts.procedures} procedure(s), ${facts.rules} rule file(s),${facts.mappings} mapping row(s)` : '—', route: '/lineage' },
    { id: 'mapping', label: 'Generate and review mappings', state: stage(hasModels), detail: hasModels ? 'Suggestions are reviewed by you; nothing is auto-approved.' : 'Needs both data models.', route: '/mapping' },
    { id: 'convert', label: 'Convert rules and validate', state: stage(hasModels && hasLogic), detail: hasLogic ? 'Uses approved mappings only.' : 'Needs procedure SQL or an uploaded rule list.', route: '/rules' },
    { id: 'export', label: 'Export', state: stage(hasModels && hasLogic), detail: 'Blocked while critical issues are unresolved.', route: '/rules' },
  ];
}
