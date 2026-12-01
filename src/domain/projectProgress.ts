import type { ProcSource, ReviewedMapping, WorkbookModel } from '@/types';
import type { ModelFacts } from './projectWorkflow';
import { collectSourceRules, resolveRules, ruleIssues, type RuleOutput } from './projectConversion';
import { colKey, fedKeySet, isLoadPathTable, coverageColumns } from './selectors';
import { runValidation } from './validate';

/**
 * Where an uploaded project really stands, computed from its metadata, the approved mappings (Agent 4) and the reviewer's rule
 * decisions. Recomputed on every change, so a step is only ever "done" while the underlying facts hold.
 */
export function computeProgress(i: {
  model: WorkbookModel; procs: ProcSource[]; reviewed: ReviewedMapping[]; outputs: Record<string, RuleOutput>;
  functions: Set<string> | null; ruleFiles: number; exported: boolean;
}): ModelFacts {
  const { model } = i;
  const fed = fedKeySet(model);
  const approved = new Set(i.reviewed.map((r) => colKey(r.targetTable, r.targetColumn)));
  let total = 0; let covered = 0;
  for (const t of model.tables) {
    if (!isLoadPathTable(t)) continue;
    for (const c of coverageColumns(t)) {
      total++;
      const k = colKey(t.name, c.name);
      if (fed.has(k) || approved.has(k)) covered++;
    }
  }
  const resolved = resolveRules(model, collectSourceRules(model, i.procs), i.reviewed);
  let decided = 0; let approvedRules = 0;
  for (const r of resolved) {
    const out = i.outputs[r.rule.id];
    if (out?.decision === 'rejected') { decided++; continue; }
    if (out?.decision === 'approved' && !ruleIssues(r, out, model, i.functions).some((x) => x.severity === 'error')) { decided++; approvedRules++; }
  }
  return {
    sourceTables: model.tables.filter((t) => t.system === 'CrisMac').length,
    targetTables: model.tables.filter((t) => t.system === 'TRAQ').length,
    mappings: model.mappings.length, procedures: i.procs.length, rules: i.ruleFiles,
    coverage: { fed: covered, total },
    validationFails: runValidation(model, { reviewed: i.reviewed }).totals.fail,
    ruleProgress: { total: resolved.length, decided, approved: approvedRules },
    exported: i.exported,
  };
}
