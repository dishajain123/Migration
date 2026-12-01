import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Input, PageHeader } from '@/components/ui';
import { useProjectStore, type UploadOutcome } from '@/stores/projectStore';
import type { ProjectFile, ProjectInput } from '@/types/project';
import { modelTables, StagedUpload } from './StagedUpload';

const MODEL_ACCEPT = '.sql,.ddl,.csv,.tsv,.xlsx,.xlsm,.json,.xml';
const MODEL_HINT = 'SQL DDL, CSV or Excel table lists, JSON or XML schemas. Tables, columns, types, keys and relationships are read; nothing is executed.';
const SYNTAX_ACCEPT = '.txt,.md,.markdown,.json,.xml,.yaml,.yml,.csv,.tsv,.sql,.xlsx,.xlsm,.pdf';
const SYNTAX_HINT = 'Syntax or DSL specs, function lists, transformation templates, examples, rule documentation. PDFs are kept but cannot be read: upload their text instead.';

type StepId = 'details' | 'source' | 'target' | 'syntax';
const STEPS: { id: StepId; label: string; required: boolean }[] = [
  { id: 'details', label: 'Project details', required: true },
  { id: 'source', label: 'Source system and data model', required: true },
  { id: 'target', label: 'Target system and data model', required: true },
  { id: 'syntax', label: 'Target syntax and documentation', required: false },
];

const area = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary';
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs"><span className="mb-1 block font-medium text-fg">{label}</span>{children}</label>;
}

/** New migration project: details, then the source and target data models (required), then optional target syntax. Files are validated before anything is saved. */
export function NewProjectPage() {
  const navigate = useNavigate();
  const { createWithFiles, activate } = useProjectStore();
  const [step, setStep] = useState<StepId>('details');
  const [v, setV] = useState<ProjectInput>({ name: '', description: '', source: { name: '', technology: '' }, target: { name: '', technology: '' }, objectives: '', targetSyntaxNotes: '', allowAiContext: false });
  const [src, setSrc] = useState<ProjectFile[]>([]);
  const [tgt, setTgt] = useState<ProjectFile[]>([]);
  const [syn, setSyn] = useState<ProjectFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; files: UploadOutcome[] } | null>(null);

  const ok = useMemo(() => ({
    details: !!v.name.trim(),
    source: !!v.source.name.trim() && modelTables(src) > 0,
    target: !!v.target.name.trim() && modelTables(tgt) > 0,
    syntax: true,
  }), [v.name, v.source.name, v.target.name, src, tgt]);
  const ready = ok.details && ok.source && ok.target;
  const missing = [
    !ok.details && 'a project name',
    !v.source.name.trim() && 'the source system name',
    modelTables(src) === 0 && 'a source data model that defines at least one table',
    !v.target.name.trim() && 'the target system name',
    modelTables(tgt) === 0 && 'a target data model that defines at least one table',
  ].filter((x): x is string => !!x);
  const idx = STEPS.findIndex((s) => s.id === step);
  const syntaxProvided = !!v.targetSyntaxNotes?.trim() || syn.length > 0;

  const create = async () => {
    setBusy(true); setError(null);
    // Files that cannot be read at all are not saved; everything else (including reference-only files) is kept with its original content.
    const files = [...src, ...tgt, ...syn].filter((f) => f.status !== 'error');
    const r = await createWithFiles({ ...v, name: v.name.trim(), source: { ...v.source, name: v.source.name.trim() }, target: { ...v.target, name: v.target.name.trim() } }, files);
    setBusy(false);
    if (!r.id) { setError('The project could not be created. Is the gateway running (npm run gateway)?'); return; }
    if (r.failed.length) { setFailed({ id: r.id, files: r.failed }); return; }
    activate(r.id, 'data-model');
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="New migration project" description="Describe the project, upload both data models, and optionally add target syntax. You can add mappings, SQL and rules afterwards."
        right={<Link to="/projects"><Button variant="outline" size="sm"><ArrowLeft size={14} /> Projects</Button></Link>} />

      <ol className="grid gap-2 sm:grid-cols-4" aria-label="Steps">
        {STEPS.map((s, i) => {
          const done = ok[s.id] && (s.id !== 'syntax' || syntaxProvided);
          return (
            <li key={s.id}>
              <button type="button" onClick={() => setStep(s.id)} aria-current={step === s.id ? 'step' : undefined}
                className={`flex w-full items-start gap-2 rounded-lg border p-2.5 text-left text-xs transition-colors ${step === s.id ? 'border-primary bg-primarybg' : 'border-border hover:bg-surface2'}`}>
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${done ? 'bg-ok text-bg' : 'bg-surface2 text-muted'}`}>{done ? <Check size={12} /> : i + 1}</span>
                <span><span className="block font-medium">{s.label}</span><span className="text-muted">{s.required ? 'Required' : 'Optional'}</span></span>
              </button>
            </li>
          );
        })}
      </ol>

      <Card>
        <div className="space-y-4 p-4">
          {step === 'details' && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2"><Field label="Project name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Core banking to new ledger" autoFocus /></Field></div>
              <div className="md:col-span-2"><Field label="Description (optional)"><textarea className={area} rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field></div>
              <div className="md:col-span-2"><Field label="Objectives and requirements (optional)"><textarea className={area} rows={3} value={v.objectives} onChange={(e) => setV({ ...v, objectives: e.target.value })} /></Field></div>
              <label className="flex items-start gap-2 text-xs md:col-span-2">
                <input type="checkbox" className="mt-0.5" checked={v.allowAiContext} onChange={(e) => setV({ ...v, allowAiContext: e.target.checked })} />
                <span><span className="font-medium text-fg">Allow AI features to use this project's content.</span> <span className="text-muted">Only retrieved excerpts are sent to your configured provider. Off by default; you can change it later.</span></span>
              </label>
            </div>
          )}

          {step === 'source' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Source system name"><Input value={v.source.name} onChange={(e) => setV({ ...v, source: { ...v.source, name: e.target.value } })} placeholder="e.g. Legacy ERP" autoFocus /></Field>
                <Field label="Database / application type (optional)"><Input value={v.source.technology} onChange={(e) => setV({ ...v, source: { ...v.source, technology: e.target.value } })} placeholder="e.g. SQL Server" /></Field>
              </div>
              <StagedUpload category="source" files={src} others={[...tgt, ...syn]} onChange={setSrc} accept={MODEL_ACCEPT} hint={MODEL_HINT} />
              {src.length > 0 && modelTables(src) === 0 && <p className="text-xs text-warn" role="alert">None of these files defines a table yet. Check the messages above, or choose columns for CSV files.</p>}
            </>
          )}

          {step === 'target' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Target system name"><Input value={v.target.name} onChange={(e) => setV({ ...v, target: { ...v.target, name: e.target.value } })} placeholder="e.g. New ledger" autoFocus /></Field>
                <Field label="Database / application type (optional)"><Input value={v.target.technology} onChange={(e) => setV({ ...v, target: { ...v.target, technology: e.target.value } })} placeholder="e.g. PostgreSQL" /></Field>
              </div>
              <StagedUpload category="target" files={tgt} others={[...src, ...syn]} onChange={setTgt} accept={MODEL_ACCEPT} hint={MODEL_HINT} />
              {tgt.length > 0 && modelTables(tgt) === 0 && <p className="text-xs text-warn" role="alert">None of these files defines a table yet. Check the messages above, or choose columns for CSV files.</p>}
            </>
          )}

          {step === 'syntax' && (
            <>
              <p className="text-xs text-muted">Optional. {syntaxProvided ? 'Rule conversion will follow this syntax and flag anything it does not cover.' : `Without it, rules are generated from the ${v.target.name.trim() || 'target'} metadata alone and unsupported operations are flagged, never guessed.`}</p>
              <StagedUpload category="target-syntax" files={syn} others={[...src, ...tgt]} onChange={setSyn} accept={SYNTAX_ACCEPT} hint={SYNTAX_HINT} />
              <Field label="Or enter syntax / instructions manually">
                <textarea className={area} rows={5} value={v.targetSyntaxNotes} onChange={(e) => setV({ ...v, targetSyntaxNotes: e.target.value })}
                  placeholder={'e.g. Conditions use IF(cond)THEN(a)ELSE(b)\nFunctions: COALESCE, TRIM, DATEDIFF'} />
                <span className="mt-1 block text-muted">A line "Functions: A, B, C" turns on function checking; without one, functions are reported as unverified.</span>
              </Field>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
          <Button variant="outline" size="sm" disabled={idx === 0 || busy} onClick={() => setStep(STEPS[idx - 1].id)}><ArrowLeft size={14} /> Back</Button>
          <div className="flex flex-wrap items-center gap-2">
            {missing.length > 0 && <span className="text-xs text-muted">Still needed: {missing.join('; ')}.</span>}
            {idx < STEPS.length - 1 && <Button variant="outline" size="sm" disabled={busy} onClick={() => setStep(STEPS[idx + 1].id)}>{idx === 2 ? 'Next (optional step)' : 'Next'} <ArrowRight size={14} /></Button>}
            <Button size="sm" disabled={!ready || busy} onClick={() => void create()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {busy ? 'Creating…' : 'Create project'}</Button>
          </div>
        </div>
      </Card>

      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
      {failed && (
        <Card><div className="space-y-2 p-4 text-sm">
          <p className="font-medium text-warn">The project was created, but {failed.files.length} file(s) could not be saved:</p>
          <ul className="text-xs text-bad">{failed.files.map((f) => <li key={f.name}>{f.name}: {f.message}</li>)}</ul>
          <Button size="sm" onClick={() => navigate(`/projects/${encodeURIComponent(failed.id)}`)}>Open the project and add them again</Button>
        </div></Card>
      )}
      {(src.length + tgt.length + syn.length) > 0 && <p className="text-xs text-muted"><Badge tone="info">Staged</Badge> {src.length} source, {tgt.length} target and {syn.length} syntax file(s) are validated here and saved when you create the project.</p>}
    </div>
  );
}
