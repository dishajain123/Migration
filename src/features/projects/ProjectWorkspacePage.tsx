import { ArrowLeft, CheckCircle2, Circle, CircleAlert, CircleDashed } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge, Button, Card, CardHeader, PageHeader } from '@/components/ui';
import { allowedFunctions } from '@/domain/projectConversion';
import { computeProgress } from '@/domain/projectProgress';
import { workflowSteps, type ModelFacts, type StepState } from '@/domain/projectWorkflow';
import { services } from '@/services';
import { loadActiveProject } from '@/services/projectData';
import { useProjectRuleStore } from '@/stores/projectRuleStore';
import { useProjectStore } from '@/stores/projectStore';
import { selectReviewedMappings, useReviewStore } from '@/stores/reviewStore';
import type { ProcSource, WorkbookModel } from '@/types';
import { FileManager } from './FileManager';
import { ProjectForm } from './ProjectForm';

const ICON: Record<StepState, { icon: typeof Circle; cls: string; label: string }> = {
  done: { icon: CheckCircle2, cls: 'text-ok', label: 'Done' }, ready: { icon: Circle, cls: 'text-primary', label: 'Ready' },
  blocked: { icon: CircleDashed, cls: 'text-muted', label: 'Waiting for earlier steps' }, attention: { icon: CircleAlert, cls: 'text-warn', label: 'Needs attention' },
};

/** One project: its configuration, files and where it stands in the migration workflow. */
export function ProjectWorkspacePage() {
  const { id = '' } = useParams();
  const { projects, status, error, activeId, load, update, activate } = useProjectStore();
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState<{ model: WorkbookModel; procs: ProcSource[]; functions: Set<string> | null; ruleFiles: number } | null>(null);
  const project = projects.find((p) => p.id === id);
  const isActive = id === activeId;
  const fileKey = project?.files.map((f) => `${f.id}:${f.hash}:${f.status}:${f.category}`).join('|') ?? '';
  const mappingDecisions = useReviewStore((s) => s.mappingDecisions);
  const manual = useReviewStore((s) => s.manualMappings);
  const outputs = useProjectRuleStore((s) => s.outputs);
  const exportedAt = useProjectRuleStore((s) => s.exportedAt);

  useEffect(() => { if (status === 'idle') void load(); }, [status, load]);

  // The same model, procedures and syntax the agents use; only available for the active project.
  useEffect(() => {
    if (!isActive) { setLoaded(null); return; }
    let alive = true;
    Promise.all([services.dataModel.exportMetadata(), services.procedures.listSources(), loadActiveProject().catch(() => null)]).then(([m, procs, ctx]) => {
      if (!alive || !m.data) return;
      setLoaded({
        model: m.data, procs: procs.data ?? [], functions: allowedFunctions(ctx?.project.targetSyntaxNotes ?? '', ctx?.files ?? []),
        ruleFiles: ctx?.files.filter((f) => f.category === 'business-rules' && f.status === 'parsed' && f.config?.purpose === 'rules').length ?? 0,
      });
    });
    return () => { alive = false; };
  }, [isActive, fileKey]);

  // Recomputed on every approval, decision or export, so each tick reflects the current state.
  const facts: ModelFacts | null = useMemo(() => {
    if (!loaded) return null;
    if (project?.builtIn) {
      return { sourceTables: loaded.model.tables.filter((t) => t.system === 'CrisMac').length, targetTables: loaded.model.tables.filter((t) => t.system === 'TRAQ').length, mappings: loaded.model.mappings.length, procedures: loaded.procs.length, rules: loaded.ruleFiles };
    }
    return computeProgress({ model: loaded.model, procs: loaded.procs, reviewed: selectReviewedMappings({ mappingDecisions, manualMappings: manual }), outputs, functions: loaded.functions, ruleFiles: loaded.ruleFiles, exported: !!exportedAt });
  }, [loaded, project?.builtIn, mappingDecisions, manual, outputs, exportedAt]);

  if (!project) {
    return (
      <div>
        <PageHeader title="Project" description="This project was not found." right={<Link to="/projects"><Button variant="outline"><ArrowLeft size={14} /> Projects</Button></Link>} />
        {status === 'loading' ? <p className="text-sm text-muted">Loading…</p> : error ? <p className="text-sm text-bad">{error}</p> : <p className="text-sm text-muted">It may have been deleted.</p>}
      </div>
    );
  }
  const steps = workflowSteps(project, facts);

  return (
    <div className="space-y-4">
      <PageHeader
        title={project.name}
        description={<>{project.source.name}{project.source.technology && ` (${project.source.technology})`} → {project.target.name}{project.target.technology && ` (${project.target.technology})`}{project.description && ` · ${project.description}`}</>}
        right={<span className="flex flex-wrap items-center gap-2">
          <Link to="/projects"><Button variant="outline" size="sm"><ArrowLeft size={14} /> Projects</Button></Link>
          {!project.builtIn && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>}
          {isActive ? <Badge tone="ok">Active project</Badge> : <Button size="sm" onClick={() => activate(project.id)}>Use this project</Button>}
        </span>}
      />
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Workflow" subtitle="Revisit any step; only what changed is recomputed." />
          <ol className="space-y-2 p-4 text-sm">
            {steps.map((s, i) => {
              const { icon: Icon, cls, label } = ICON[s.state];
              const body = (
                <span className="flex items-start gap-2">
                  <Icon size={16} className={`mt-0.5 shrink-0 ${cls}`} aria-label={label} />
                  <span><span className="font-medium">{i + 1}. {s.label}</span><span className="block text-xs text-muted">{s.detail}</span></span>
                </span>
              );
              return <li key={s.id}>{s.route && isActive ? <Link to={s.route} className="block rounded-md p-1 hover:bg-surface2">{body}</Link> : <div className="p-1">{body}</div>}</li>;
            })}
          </ol>
          {!isActive && <p className="border-t border-border px-4 py-3 text-xs text-muted">Make this the active project to analyse it in the agent screens.</p>}
        </Card>
        <div className="space-y-4 lg:col-span-2">
          {project.builtIn ? (
            <Card><div className="space-y-2 p-4 text-sm text-muted">
              <p>This bundled sample migrates CrisMAC to TRAQ from <code>public/data</code> (workbook CSV, 14 sample procedures, TRAQ rule templates). It is a migration profile, not part of the generic architecture. It has no uploads; create a project to migrate your own systems.</p>
            </div></Card>
          ) : <FileManager projectId={project.id} files={project.files} />}
          {!project.builtIn && (
            <Card>
              <CardHeader title="Requirements" />
              <dl className="space-y-3 p-4 text-sm">
                <div><dt className="text-xs font-medium text-muted">Objectives</dt><dd className="whitespace-pre-wrap">{project.objectives || 'Not provided.'}</dd></div>
                <div><dt className="text-xs font-medium text-muted">Target syntax notes</dt><dd className="whitespace-pre-wrap">{project.targetSyntaxNotes || 'Not provided.'}</dd></div>
                <div><dt className="text-xs font-medium text-muted">AI access to project content</dt><dd>{project.allowAiContext ? <Badge tone="warn">Allowed</Badge> : <Badge>Not allowed</Badge>}</dd></div>
              </dl>
            </Card>
          )}
        </div>
      </div>
      {editing && <ProjectForm open project={project} onClose={() => setEditing(false)} onSubmit={(input) => update(project.id, input)} />}
    </div>
  );
}
