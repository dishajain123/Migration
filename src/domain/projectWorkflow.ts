import type { ProjectFileMeta, ProjectSummary } from '@/types/project';

export type StepState = 'done' | 'ready' | 'blocked' | 'attention';
export interface WorkflowStep { id: string; label: string; state: StepState; detail: string; route?: string }

export interface ModelFacts {
  sourceTables: number;
  targetTables: number;
  mappings: number;
  procedures: number;
  rules: number;
  /** Target columns fed by an uploaded or approved mapping, out of all load-path target columns. */
  coverage?: { fed: number; total: number };
  /** Failed metadata validation checks (documented plus approved mappings). */
  validationFails?: number;
  /** Rules found, rules with a final decision (approved without errors, or rejected), and approved ones. */
  ruleProgress?: { total: number; decided: number; approved: number };
  /** True once a validated export was downloaded. */
  exported?: boolean;
}

const count = (files: ProjectFileMeta[], status: ProjectFileMeta['status']) => files.filter((f) => f.status === status).length;

/**
 * Where a project stands in the migration workflow. A step is "done" only when the facts say so (it is recomputed on every
 * change): parsed files, both models present, every target column fed, every rule decided with validation clean, and a
 * validated export actually downloaded.
 */
export function workflowSteps(p: ProjectSummary, facts: ModelFacts | null): WorkflowStep[] {
  const configured = !!p.name.trim() && !!p.source.name.trim() && !!p.target.name.trim();
  const unreadable = count(p.files, 'needs-config') + count(p.files, 'error');
  const parsed = count(p.files, 'parsed');
  const hasModels = !!facts && facts.sourceTables > 0 && facts.targetTables > 0;
  const hasLogic = !!facts && (facts.procedures > 0 || facts.rules > 0);
  const hasMappings = !!facts && facts.mappings > 0;
  const needFiles = p.files.length === 0;
  const cov = facts?.coverage;
  const rp = facts?.ruleProgress;
  const fails = facts?.validationFails ?? 0;
  const mappingDone = !!cov && cov.total > 0 && cov.fed === cov.total;
  const rulesDone = !!rp && rp.total > 0 && rp.decided === rp.total && rp.approved > 0 && fails === 0;
  const pct = cov && cov.total ? Math.round((cov.fed / cov.total) * 100) : 0;
  const stage = (ok: boolean): StepState => (ok ? 'ready' : 'blocked');
  return [
    { id: 'configure', label: 'Configure source and target', state: configured ? 'done' : 'attention', detail: configured ? `${p.source.name} → ${p.target.name}` : 'Name the source and target systems.' },
    { id: 'upload', label: 'Upload files', state: needFiles ? 'attention' : 'done', detail: needFiles ? 'Upload at least a source and a target data model.' : `${p.files.length} file(s)` },
    { id: 'parse', label: 'Parse and normalise', state: needFiles ? 'blocked' : unreadable ? 'attention' : 'done', detail: needFiles ? 'Nothing to parse yet.' : unreadable ? `${unreadable} file(s) need a column choice or have errors.` : `${parsed} parsed, ${p.files.length - parsed} kept as context.` },
    { id: 'models', label: 'Analyse data models', state: hasModels ? 'done' : 'blocked', detail: facts ? `${facts.sourceTables} source / ${facts.targetTables} target tables${hasModels ? '' : ': both models are needed'}` : 'Make this the active project to analyse it.', route: '/data-model' },
    { id: 'logic', label: 'Analyse dependencies and logic', state: hasLogic && hasMappings ? 'done' : hasLogic || hasMappings ? 'attention' : 'blocked', detail: facts ? `${facts.procedures} procedure(s), ${facts.rules} rule file(s), ${facts.mappings} mapping row(s)${hasMappings ? '' : ': upload a mapping file'}${hasLogic ? '' : ': upload procedure SQL or a rule list'}` : '—', route: '/lineage' },
    { id: 'mapping', label: 'Generate and review mappings', state: !hasModels ? 'blocked' : !cov ? 'ready' : mappingDone ? 'done' : 'attention', detail: !hasModels ? 'Needs both data models.' : cov ? (mappingDone ? `All ${cov.total} target columns are mapped.` : `${cov.fed} of ${cov.total} target columns mapped (${pct}%). Approve suggestions or add mappings.`) : 'Suggestions are reviewed by you; nothing is auto-approved.', route: '/mapping' },
    { id: 'convert', label: 'Convert rules and validate', state: !(hasModels && hasLogic) ? 'blocked' : !rp ? 'ready' : rulesDone ? 'done' : 'attention', detail: !hasLogic ? 'Needs procedure SQL or an uploaded rule list.' : rp ? `${rp.decided} of ${rp.total} rules decided (${rp.approved} approved); ${fails} validation failure(s)${rulesDone ? '' : '. Decide every rule and clear failures.'}` : 'Uses approved mappings only.', route: '/rules' },
    { id: 'export', label: 'Export', state: !(hasModels && hasLogic) ? 'blocked' : facts?.exported && rulesDone ? 'done' : stage(rp ? rulesDone : true), detail: facts?.exported && rulesDone ? 'Validated export downloaded.' : rulesDone ? 'Ready: download the validated export from Rules.' : 'Blocked while critical issues are unresolved.', route: '/rules' },
  ];
}
