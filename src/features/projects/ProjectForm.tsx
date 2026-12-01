import { useState, type ReactNode } from 'react';
import { Dialog } from '@/components/Dialog';
import { Button, Input } from '@/components/ui';
import type { ProjectInput, ProjectSummary } from '@/types/project';

const empty: ProjectInput = { name: '', description: '', source: { name: '', technology: '' }, target: { name: '', technology: '' }, objectives: '', targetSyntaxNotes: '', allowAiContext: false };

const fromProject = (p: ProjectSummary): ProjectInput => ({
  name: p.name, description: p.description, profileId: p.profileId, source: p.source, target: p.target, objectives: p.objectives, targetSyntaxNotes: p.targetSyntaxNotes, allowAiContext: p.allowAiContext,
});

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="mb-1 block font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-muted">{hint}</span>}
    </label>
  );
}

const area = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary';

/** Create or edit a migration project: names, technologies, objectives, target syntax notes and the AI-context consent. */
export function ProjectForm({ open, project, onClose, onSubmit }: {
  open: boolean; project?: ProjectSummary; onClose: () => void; onSubmit: (input: ProjectInput) => Promise<boolean>;
}) {
  const [v, setV] = useState<ProjectInput>(() => (project ? fromProject(project) : empty));
  const [busy, setBusy] = useState(false);
  const valid = v.name.trim() && v.source.name.trim() && v.target.name.trim();
  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit({ ...v, name: v.name.trim(), source: { ...v.source, name: v.source.name.trim() }, target: { ...v.target, name: v.target.name.trim() } });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog
      open={open} onClose={onClose} size="lg" title={project ? 'Edit project' : 'New migration project'}
      description="Systems are named by you; nothing here assumes a particular source or target."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => void submit()} disabled={!valid || busy}>{busy ? 'Saving…' : project ? 'Save' : 'Create project'}</Button></>}
    >
      <div className="grid gap-4 px-5 py-4 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Project name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Core banking to new ledger" autoFocus /></Field></div>
        <Field label="Source system name"><Input value={v.source.name} onChange={(e) => setV({ ...v, source: { ...v.source, name: e.target.value } })} placeholder="e.g. Legacy ERP" /></Field>
        <Field label="Source type" hint="Database or application, e.g. SQL Server, Oracle, SAP."><Input value={v.source.technology} onChange={(e) => setV({ ...v, source: { ...v.source, technology: e.target.value } })} /></Field>
        <Field label="Target system name"><Input value={v.target.name} onChange={(e) => setV({ ...v, target: { ...v.target, name: e.target.value } })} placeholder="e.g. New ledger" /></Field>
        <Field label="Target type" hint="Database, application or rule engine."><Input value={v.target.technology} onChange={(e) => setV({ ...v, target: { ...v.target, technology: e.target.value } })} /></Field>
        <div className="md:col-span-2"><Field label="Description"><textarea className={area} rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field></div>
        <div className="md:col-span-2"><Field label="Migration objectives and requirements"><textarea className={area} rows={3} value={v.objectives} onChange={(e) => setV({ ...v, objectives: e.target.value })} /></Field></div>
        <div className="md:col-span-2">
          <Field label="Target syntax notes" hint="Functions, operators, date semantics or rule-engine constraints the conversion must respect. Used as context for AI conversion; upload the full specification as a Documentation file for more detail.">
            <textarea className={area} rows={3} value={v.targetSyntaxNotes} onChange={(e) => setV({ ...v, targetSyntaxNotes: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-start gap-2 text-xs md:col-span-2">
          <input type="checkbox" className="mt-0.5" checked={v.allowAiContext} onChange={(e) => setV({ ...v, allowAiContext: e.target.checked })} />
          <span><span className="font-medium text-fg">Allow sending project content to the AI provider.</span> <span className="text-muted">Table and column names, SQL, rules and uploaded documents are sent to the provider you configured in AI Settings, only as the retrieved excerpts a request needs. Off by default; AI features that need it stay disabled until you allow it.</span></span>
        </label>
      </div>
    </Dialog>
  );
}
