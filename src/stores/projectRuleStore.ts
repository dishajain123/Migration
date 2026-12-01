import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ConversionProposal, RuleOutput } from '@/domain/projectConversion';
import { scopedKey } from '@/services/activeProject';

/**
 * Generic Agent 5 workspace state for the active project: the target expressions (AI drafts or manual) and the reviewer's
 * decisions. Mappings are NOT stored here; they live in Agent 4's store (reviewStore) and the project model.
 * Storage is scoped to the active project (see services/activeProject.ts).
 */
interface ProjectRuleState {
  outputs: Record<string, RuleOutput>;
  /** ISO time the validated export was last downloaded; drives the workflow's Export step. */
  exportedAt: string | null;
  markExported: () => void;
  applyAi: (items: ConversionProposal[], by: { provider: string; model: string }) => void;
  edit: (id: string, expression: string, explanation?: string) => void;
  decide: (ids: string[], decision: 'approved' | 'rejected' | null) => void;
  reset: (id: string) => void;
}

const now = () => new Date().toISOString();

export const useProjectRuleStore = create<ProjectRuleState>()(
  persist(
    (set, get) => ({
      outputs: {},
      exportedAt: null,
      markExported() { set({ exportedAt: now() }); },
      applyAi(items, by) {
        const next = { ...get().outputs };
        for (const it of items) next[it.ruleId] = { expression: it.expression, explanation: it.explanation, origin: 'ai', confidence: it.confidence, provider: by.provider, model: by.model, editedAt: now() };
        set({ outputs: next });
      },
      edit(id, expression, explanation) {
        const cur = get().outputs[id];
        // An edited expression is a new draft: any earlier approval no longer applies to it.
        set({ outputs: { ...get().outputs, [id]: { expression, explanation: explanation ?? cur?.explanation ?? '', origin: 'manual', editedAt: now() } } });
      },
      decide(ids, decision) {
        const next = { ...get().outputs };
        for (const id of ids) { const cur = next[id]; if (cur) next[id] = { ...cur, decision: decision ?? undefined, editedAt: now() }; }
        set({ outputs: next });
      },
      reset(id) {
        const next = { ...get().outputs };
        delete next[id];
        set({ outputs: next });
      },
    }),
    { name: scopedKey('migration-project-rules-v1') },
  ),
);
