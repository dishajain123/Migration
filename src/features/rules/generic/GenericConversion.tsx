import { Check, Loader2, Sparkles, Undo2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '@/components/Dialog';
import { ExportMenu } from '@/components/ExportMenu';
import { AsyncView, Badge, Button, Card, CardHeader, DataTable, Input, Select, Stat, type Tone } from '@/components/ui';
import {
  allowedFunctions, hasTargetSyntax, collectSourceRules, reviewReport, resolveRules, ruleIssues, templateColumns, unfilledTemplateColumns, validatedExport, type ResolvedRule, type RuleOutput,
} from '@/domain/projectConversion';
import { readRows } from '@/domain/ingest/tabular';
import { useActiveProject } from '@/hooks/useActiveProject';
import { useAsync } from '@/hooks/useAsync';
import { services } from '@/services';
import { loadActiveProject } from '@/services/projectData';
import { useProjectRuleStore } from '@/stores/projectRuleStore';
import { withRateLimitRecovery } from '@/stores/rateLimitStore';
import { selectReviewedMappings, useReviewStore } from '@/stores/reviewStore';
import type { ApiResult, ProcSource, WorkbookModel } from '@/types';

interface Inputs { model: WorkbookModel; procs: ProcSource[]; layout: { file: string; columns: string[] } | null; functions: Set<string> | null; hasSyntax: boolean }
type View = 'all' | 'blocked' | 'draft' | 'ready' | 'approved' | 'rejected';
const BATCH = 8;

type Row = { res: ResolvedRule; out: RuleOutput | undefined; errors: number; warnings: number; view: Exclude<View, 'all'> };

const VIEW_TONE: Record<Exclude<View, 'all'>, Tone> = { blocked: 'bad', draft: 'neutral', ready: 'info', approved: 'ok', rejected: 'warn' };
const VIEW_LABEL: Record<Exclude<View, 'all'>, string> = { blocked: 'Blocked', draft: 'Needs expression', ready: 'Ready to approve', approved: 'Approved', rejected: 'Rejected' };

/** Agent 5 for any source/target pair: convert source logic to the target syntax the project describes, validate it, review it, export it. */
export function GenericConversion() {
  const project = useActiveProject();
  const inputs = useAsync(async (): Promise<ApiResult<Inputs>> => {
    const [m, p] = await Promise.all([services.dataModel.exportMetadata(), services.procedures.listSources()]);
    if (!m.data) return { data: null, meta: m.meta, error: m.error };
    // An uploaded output template (CSV) decides the export layout; without one the default layout is used.
    const ctx = await loadActiveProject().catch(() => null);
    const tpl = ctx?.files.find((f) => f.category === 'output-template' && (f.format === 'csv' || f.format === 'tsv'));
    const layout = tpl ? { file: tpl.name, columns: templateColumns(readRows(tpl.content)) } : null;
    const notes = ctx?.project.targetSyntaxNotes ?? '';
    return { data: { model: m.data, procs: p.data ?? [], layout, functions: allowedFunctions(notes, ctx?.files ?? []), hasSyntax: hasTargetSyntax(notes, ctx?.files ?? []) }, meta: m.meta };
  }, []);
  const mappingDecisions = useReviewStore((s) => s.mappingDecisions);
  const manual = useReviewStore((s) => s.manualMappings);
  const reviewed = useMemo(() => selectReviewedMappings({ mappingDecisions, manualMappings: manual }), [mappingDecisions, manual]);
  const { outputs, applyAi, edit, decide, reset, markExported } = useProjectRuleStore();
  const [view, setView] = useState<View>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const functions = inputs.data?.functions ?? null;
  const resolved = useMemo(() => (inputs.data ? resolveRules(inputs.data.model, collectSourceRules(inputs.data.model, inputs.data.procs), reviewed) : []), [inputs.data, reviewed]);
  const rows: Row[] = useMemo(() => resolved.map((res) => {
    const out = outputs[res.rule.id];
    const issues = inputs.data ? ruleIssues(res, out, inputs.data.model, functions) : [];
    const errors = issues.filter((i) => i.severity === 'error').length;
    const view: Row['view'] = out?.decision === 'rejected' ? 'rejected' : out?.decision === 'approved' && errors === 0 ? 'approved' : errors > 0 ? (out ? 'blocked' : (res.target.chosen ? 'draft' : 'blocked')) : 'ready';
    return { res, out, errors, warnings: issues.filter((i) => i.severity === 'warning').length, view };
  }), [resolved, outputs, inputs.data, functions]);

  const shown = rows.filter((r) => (view === 'all' || r.view === view) && `${r.res.rule.label} ${r.res.rule.provenance}`.toLowerCase().includes(q.toLowerCase()));
  const current = rows.find((r) => r.res.rule.id === selected) ?? null;
  const counts = (v: Row['view']) => rows.filter((r) => r.view === v).length;
  const readyIds = rows.filter((r) => r.view === 'ready').map((r) => r.res.rule.id);
  const askable = rows.filter((r) => !r.out && r.res.target.chosen).map((r) => r.res);

  const exportInput = () => ({
    resolved, outputs, issuesOf: (r: ResolvedRule) => (inputs.data ? ruleIssues(r, outputs[r.rule.id], inputs.data.model, functions) : []),
    columns: inputs.data?.layout?.columns, sourceName: project.sourceName, targetName: project.targetName, generatedAt: new Date().toISOString(),
  });
  const unfilled = inputs.data?.layout ? unfilledTemplateColumns(inputs.data.layout.columns) : [];

  const convert = async () => {
    const batch = askable.slice(0, BATCH);
    if (!batch.length) return;
    setBusy(true); setMessage(null);
    const r = await withRateLimitRecovery((o) => services.ai.convertProjectRules({ rules: batch }, o));
    setBusy(false);
    if (!r.data) { setMessage({ tone: 'bad', text: r.error?.message ?? 'The AI request failed.' }); return; }
    applyAi(r.data.proposals, { provider: r.meta.provider ?? 'AI', model: r.meta.model ?? '' });
    const left = r.data.unresolved.length + r.data.rejected.length;
    setMessage({ tone: 'ok', text: `${r.data.proposals.length} draft(s) added. ${left ? `${left} could not be converted (rejected by validation or left unresolved by the model); see each rule.` : ''}` });
  };

  const validated = inputs.data ? validatedExport(exportInput()) : null;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Rules found" value={rows.length} hint="From uploaded SQL and rule lists" />
        <Stat label="Blocked" value={counts('blocked')} hint="Mapping or expression problems" />
        <Stat label="Need expression" value={counts('draft')} hint="Mapped; not converted yet" />
        <Stat label="Ready to approve" value={counts('ready')} hint="Passed all checks" />
        <Stat label="Approved" value={counts('approved')} hint="Included in validated export" />
      </div>
      <Card>
        <CardHeader
          title="Convert and review"
          subtitle={`${project.sourceName} logic → ${project.targetName} syntax. Source logic is shown verbatim; AI drafts are validated against the target data model and never auto-approved.`}
          right={<div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void convert()} disabled={busy || askable.length === 0} title="Sends only these rules, their mapped columns, the syntax notes and a few retrieved document excerpts to your AI provider.">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} {busy ? 'Converting…' : `Convert with AI (${Math.min(BATCH, askable.length)} of ${askable.length})`}
            </Button>
            <Button size="sm" variant="success" onClick={() => setConfirmAll(true)} disabled={readyIds.length === 0} title="Approves every rule that has an expression and passes all checks. Rules with errors, no expression or a rejection are left untouched."><Check size={13} /> Bulk approve all ({readyIds.length})</Button>
            <ExportMenu baseName="converted-rules" onExported={markExported} disabled={!validated || validated.included === 0} getDoc={() => (inputs.data ? validatedExport(exportInput()).doc : null)} />
            <ExportMenu baseName="conversion-review-report" getDoc={() => (inputs.data ? reviewReport(exportInput()) : null)} />
          </div>}
        />
        <p className="border-b border-border px-4 py-2 text-xs text-muted">
          Exports: the first menu is the <b>validated</b> export (approved rules without errors only{validated ? `; ${validated.included} included, ${validated.excluded} excluded` : ''}); the second is a <b>review report</b> with drafts and blockers, not for import.
          {inputs.data?.layout ? ` Layout follows ${inputs.data.layout.file}.` : ' No output template uploaded, so a default layout is used.'}
          {unfilled.length > 0 && <span className="text-warn"> These template columns cannot be filled from known data and are left empty: {unfilled.join(', ')}.</span>}
        </p>
        {inputs.data && (
          <p className={`border-b border-border px-4 py-2 text-xs ${inputs.data.hasSyntax ? 'text-muted' : 'text-warn'}`}>
            {inputs.data.hasSyntax
              ? `Target syntax provided${functions ? ` (${functions.size} allowed function(s) listed)` : '; no "Functions:" list found, so functions are reported as unverified'}. The AI is told to use only what it names.`
              : `No target syntax provided: conversion uses only the ${project.targetName} metadata. Operations the model cannot justify are left unresolved, and functions are unverified. Add syntax notes or reference files in the project to improve this.`}
          </p>
        )}
        {message && <p role="status" className={`px-4 py-2 text-xs ${message.tone === 'ok' ? 'text-ok' : 'text-bad'}`}>{message.text}</p>}
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Input placeholder="Search rule or file…" value={q} onChange={(e) => setQ(e.target.value)} className="w-64" aria-label="Search rules" />
          <Select value={view} onChange={(e) => setView(e.target.value as View)} aria-label="Filter by status">
            <option value="all">All statuses</option>
            {(Object.keys(VIEW_LABEL) as Exclude<View, 'all'>[]).map((v) => <option key={v} value={v}>{VIEW_LABEL[v]}</option>)}
          </Select>
        </div>
        <AsyncView state={inputs} isEmpty={() => rows.length === 0} emptyMessage="No convertible logic found. Upload procedure SQL (Source or Business rules category) or a rule list CSV in the project files.">
          {() => (
            <DataTable<Row>
              rows={shown} rowKey={(r) => r.res.rule.id} selectedKey={selected ?? undefined} onRowClick={(r) => { setSelected(r.res.rule.id); setDraft(null); }} pageSize={12}
              columns={[
                { key: 'r', header: 'Rule', render: (r) => <div><div className="text-xs font-medium">{r.res.rule.label}</div><div className="font-mono text-[11px] text-muted">{r.res.rule.provenance}</div></div> },
                { key: 't', header: 'Target', render: (r) => <span className="font-mono text-xs">{r.res.target.chosen ? `${r.res.target.chosen.table}.${r.res.target.chosen.column}` : '—'}</span> },
                { key: 's', header: 'Status', render: (r) => <span className="flex items-center gap-1"><Badge tone={VIEW_TONE[r.view]}>{VIEW_LABEL[r.view]}</Badge>{r.errors > 0 && <span className="text-[11px] text-muted">{r.errors} error(s)</span>}</span> },
                { key: 'o', header: 'Expression by', render: (r) => (r.out ? (r.out.origin === 'ai' ? <Badge tone="primary">AI · {r.out.provider} · {r.out.model}</Badge> : <Badge>Manual</Badge>) : <span className="text-xs text-muted">—</span>) },
              ]}
            />
          )}
        </AsyncView>
      </Card>

      <ConfirmDialog
        open={confirmAll} title="Approve all ready rules?" confirmLabel={`Approve ${readyIds.length} rule(s)`} onCancel={() => setConfirmAll(false)}
        body={<>Approves the {readyIds.length} rule(s) that have an expression and pass every check. The other {rows.length - readyIds.length} rule(s) (blocked, without an expression, already decided or rejected) are not touched. You can still reject or clear any decision afterwards.</>}
        onConfirm={() => { decide(readyIds, 'approved'); setMessage({ tone: 'ok', text: `${readyIds.length} rule(s) approved. ${rows.length - readyIds.length} left as they were.` }); }}
      />

      {current && inputs.data && (
        <Card>
          <CardHeader title={current.res.rule.label} subtitle={`Source: ${current.res.rule.provenance}`} right={<Button size="sm" variant="outline" onClick={() => setSelected(null)}>Close</Button>} />
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Source logic (verbatim)</div>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-surface2 p-2 font-mono text-[11px]">{current.res.rule.logic}</pre>
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Column mappings used</div>
                <ul className="space-y-1 text-xs">
                  {[current.res.target, ...current.res.refs].map((c, i) => (
                    <li key={`${c.crismacTable}.${c.crismacColumn}:${i}`} className="flex flex-wrap items-center gap-1">
                      <span className="font-mono">{c.crismacTable}.{c.crismacColumn}</span><span>→</span>
                      <span className="font-mono">{c.chosen ? `${c.chosen.table}.${c.chosen.column}` : 'no target'}</span>
                      <Badge tone={c.status === 'approved' || c.status === 'documented' ? 'ok' : c.status === 'missing' ? 'bad' : 'warn'}>{c.status}</Badge>
                      {c.chosen && <Link className="text-primary underline" to={`/mapping?table=${encodeURIComponent(c.chosen.table)}`}>Open in Mapping</Link>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{project.targetName} expression</div>
                <textarea
                  className="min-h-28 w-full rounded-md border border-border bg-surface p-2 font-mono text-xs outline-none focus:border-primary"
                  aria-label="Target expression" value={draft?.id === current.res.rule.id ? draft.text : (current.out?.expression ?? '')}
                  onChange={(e) => setDraft({ id: current.res.rule.id, text: e.target.value })} placeholder="Convert with AI, or write the expression here."
                />
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={draft?.id !== current.res.rule.id} onClick={() => { if (draft) { edit(draft.id, draft.text); setDraft(null); } }}>Save expression</Button>
                  {current.out && <Button size="sm" variant="outline" onClick={() => { reset(current.res.rule.id); setDraft(null); }}><Undo2 size={13} /> Discard</Button>}
                </div>
                {current.out?.explanation && <p className="mt-1 text-xs text-muted">{current.out.explanation}</p>}
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Checks</div>
                {(() => {
                  const issues = ruleIssues(current.res, current.out, inputs.data.model, functions);
                  return issues.length === 0 ? <p className="text-xs text-ok">All checks passed.</p> : (
                    <ul className="space-y-1 text-xs">{issues.map((i, k) => <li key={`${i.code}:${k}`}><Badge tone={i.severity === 'error' ? 'bad' : i.severity === 'warning' ? 'warn' : 'info'}>{i.code}</Badge> {i.message}</li>)}</ul>
                  );
                })()}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="success" disabled={!current.out || current.errors > 0 || draft?.id === current.res.rule.id} onClick={() => decide([current.res.rule.id], 'approved')}><Check size={13} /> Approve</Button>
                <Button size="sm" variant="danger" disabled={!current.out} onClick={() => decide([current.res.rule.id], 'rejected')}><X size={13} /> Reject</Button>
                {current.out?.decision && <Button size="sm" variant="outline" onClick={() => decide([current.res.rule.id], null)}>Clear decision</Button>}
              </div>
              {current.out?.decision === 'approved' && current.errors > 0 && <p className="text-xs text-bad">This rule was approved but a mapping or expression problem appeared afterwards; it is excluded from the validated export until fixed and re-approved.</p>}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
