import { Check, Undo2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AiInsightPanel } from '@/components/AiInsightPanel';
import { InfoTip } from '@/components/InfoTip';
import { useActiveProject } from '@/hooks/useActiveProject';
import { ConfirmDialog } from '@/components/Dialog';
import { ConversionWorkspace } from './conversion/ConversionWorkspace';
import { GenericConversion } from './generic/GenericConversion';
import { DdMigration } from './conversion/DdMigration';
import { MissingColumns } from './conversion/MissingColumns';
import { AsyncView, Badge, Button, Card, CardHeader, DataTable, Input, OriginBadge, PageHeader, Select, Stat, Tabs } from '@/components/ui';
import { useAsync } from '@/hooks/useAsync';
import { services } from '@/services';
import { selectReviewedMappings, useReviewStore } from '@/stores/reviewStore';
import type { BusinessRule, RuleKind, Severity, ValidationResult } from '@/types';

type Tab = 'convert' | 'migrate' | 'gaps' | 'rules' | 'validation' | 'project-convert';
/** The CrisMAC -> TRAQ tabs are that profile's adapter; every other project uses the generic conversion tab. */
const PROFILE_TABS: Tab[] = ['convert', 'migrate', 'gaps', 'rules', 'validation'];
const GENERIC_TABS: Tab[] = ['project-convert', 'rules', 'validation'];
const KINDS: RuleKind[] = ['mandatory', 'constant', 'default', 'transform', 'constraint', 'derivation'];
const sevTone: Record<Severity, 'ok' | 'warn' | 'bad'> = { pass: 'ok', warn: 'warn', fail: 'bad' };

export function RulesPage() {
  const [params, setParams] = useSearchParams();
  const project = useActiveProject();
  const profile = project.builtIn;
  const allowed = profile ? PROFILE_TABS : GENERIC_TABS;
  const fromUrl = params.get('tab') as Tab | null;
  const tab: Tab = fromUrl && allowed.includes(fromUrl) ? fromUrl : allowed[0];
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n; }, { replace: true });
  const { sourceName, targetName } = project;
  if (!project.loaded) return <p className="text-sm text-muted" role="status">Loading project…</p>;
  return (
    <div>
      <PageHeader
        title="Agent 5 · Rule Conversion & Validation"
        description={profile
          ? "Migrate CrisMac business rules to TRAQ: upload stored procedures, map their columns through Agent 4, review the generated TRAQ rules and export them in TRAQ's Excel/CSV format. The other tabs list the rules documented in the workbook and run validation checks."
          : `Convert ${sourceName} business logic to ${targetName}: rules come from your uploaded SQL and rule lists, columns resolve through approved mappings, and every expression is validated against the ${targetName} data model before export.`}
        right={<InfoTip title="About Agent 5" align="right">
          {profile ? (
            <span><b>CrisMac SQL → TRAQ rules:</b> CrisMac keeps business rules in SQL procedures, TRAQ keeps them as derived-attribute rules in Excel/CSV. This tab converts one into the other using the approved mappings.</span>
          ) : (
            <span><b>Convert rules:</b> source logic is shown verbatim. The AI proposes {targetName} expressions from the project's syntax notes and uploaded specifications; invalid ones are dropped and none is approved for you.</span>
          )}
          <span><b>{profile ? 'Workbook rules' : 'Rules'}:</b> rules extracted from the {profile ? 'workbook' : 'uploaded metadata'} (NOT NULL flags, constants, defaults, derivations{profile ? ', Derived Attribute rules' : ' and uploaded rule lists'}).</span>
          <span><b>Validation:</b> metadata checks over the mappings, including the ones you approved in Agent 4.</span>
        </InfoTip>}
      />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={profile ? [
        { id: 'convert', label: 'CrisMac SQL → TRAQ rules' },
        { id: 'migrate', label: 'Corrected rules → TRAQ names' },
        { id: 'gaps', label: 'Missing in TRAQ' },
        { id: 'rules', label: 'Workbook rules' },
        { id: 'validation', label: 'Validation' },
      ] : [
        { id: 'project-convert', label: `${sourceName} → ${targetName} rules` },
        { id: 'rules', label: 'Rules' },
        { id: 'validation', label: 'Validation' },
      ]} />
      <div key={tab} className="anim-fade mt-3">
        {tab === 'convert' ? <ConversionWorkspace /> : tab === 'migrate' ? <DdMigration /> : tab === 'gaps' ? <MissingColumns />
          : tab === 'project-convert' ? <GenericConversion /> : tab === 'rules' ? <Rules /> : <Validation />}
      </div>
    </div>
  );
}

function Rules() {
  const state = useAsync(() => services.rules.listRules(), []);
  const decisions = useReviewStore((s) => s.ruleDecisions);
  const review = useReviewStore((s) => s.reviewRule);
  const [kind, setKind] = useState<RuleKind | ''>('');
  const [status, setStatus] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [q, setQ] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const st = (r: BusinessRule): 'pending' | 'approved' | 'rejected' => decisions[r.id]?.decision ?? 'pending';
  const visible = (state.data ?? []).filter((r) => (!kind || r.kind === kind) && (status === 'all' || st(r) === status) && `${r.table} ${r.column ?? ''} ${r.text}`.toLowerCase().includes(q.toLowerCase()));
  const pending = visible.filter((r) => st(r) === 'pending');
  const approveAll = async () => {
    setBusy(true);
    await Promise.all(pending.map((r) => review(r.id, 'approved', 'Bulk approved')));
    setBusy(false);
  };
  return (
    <Card>
      <CardHeader title="Rules" right={<span className="flex items-center gap-2">
        <Button size="sm" variant="success" disabled={pending.length === 0 || busy} onClick={() => setConfirmAll(true)} title="Approves every pending rule in the current list (respects the filters). Rejected and already approved rules are not changed."><Check size={13} /> {busy ? 'Approving…' : `Bulk approve all (${pending.length})`}</Button>
        <OriginBadge meta={state.meta} />
      </span>} />
      <ConfirmDialog
        open={confirmAll} title="Approve all pending rules?" confirmLabel={`Approve ${pending.length} rule(s)`} onCancel={() => setConfirmAll(false)}
        body={<>Approves the {pending.length} pending rule(s) in the current list{kind || status !== 'all' || q ? ' (filters applied)' : ''}. Rules you already approved or rejected are not changed.</>}
        onConfirm={() => void approveAll()}
      />
      <div className="flex flex-wrap gap-2 border-b border-border p-3">
        <Input placeholder="Search table / column / text..." value={q} onChange={(e) => setQ(e.target.value)} className="w-72" />
        <Select value={kind} onChange={(e) => setKind(e.target.value as RuleKind | '')}><option value="">All kinds</option>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></Select>
      </div>
      <AsyncView state={state} isEmpty={(d) => d.length === 0}>
        {() => {
          const rows = visible;
          return (
            <DataTable<BusinessRule> rows={rows} rowKey={(r) => r.id} pageSize={15}
              columns={[
                { key: 'k', header: 'Kind', render: (r) => <Badge tone="primary">{r.kind}</Badge> },
                { key: 't', header: 'Target', render: (r) => <span className="font-mono text-xs">{r.table}{r.column ? `.${r.column}` : ''}</span> },
                { key: 'x', header: 'Rule', render: (r) => <p className="max-w-2xl text-xs">{r.text}</p> },
                { key: 's', header: 'Source', render: (r) => <span className="text-xs text-muted">{r.sheet} · {r.rowNo}</span> },
                { key: 'st', header: 'Status', render: (r) => <Badge tone={st(r) === 'approved' ? 'ok' : st(r) === 'rejected' ? 'bad' : 'neutral'}>{st(r)}</Badge> },
                { key: 'a', header: '', render: (r) => (
                  <div className="flex gap-1">
                    <Button size="icon" variant="success" aria-label="Approve" onClick={() => review(r.id, 'approved', '')}><Check size={14} /></Button>
                    <Button size="icon" variant="danger" aria-label="Reject" onClick={() => review(r.id, 'rejected', '')}><X size={14} /></Button>
                    {decisions[r.id] && <Button size="icon" variant="outline" aria-label="Reset" onClick={() => useReviewStore.setState((s) => { const n = { ...s.ruleDecisions }; delete n[r.id]; return { ruleDecisions: n }; })}><Undo2 size={14} /></Button>}
                  </div>) },
              ]} />
          );
        }}
      </AsyncView>
    </Card>
  );
}

function Validation() {
  const mappingDecisions = useReviewStore((s) => s.mappingDecisions);
  const manual = useReviewStore((s) => s.manualMappings);
  const reviewed = useMemo(() => selectReviewedMappings({ mappingDecisions, manualMappings: manual }), [mappingDecisions, manual]);
  const state = useAsync(() => services.rules.validate({ reviewed }), [reviewed]);
  const [sev, setSev] = useState<Severity | ''>('');
  const [check, setCheck] = useState('');
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>Includes {reviewed.length} human-reviewed mapping(s) from Agent 4 (check C7).</span>
        <Button size="sm" variant="outline" onClick={state.reload}>Re-run validation</Button>
      </div>
      <AiInsightPanel title="AI validation review" resetKey={String(reviewed.length)} run={(o) => services.ai.reviewValidation(reviewed, o)} actionLabel="Review results with AI" />
      <AsyncView state={state}>
        {(rep) => {
          const checks = Array.from(new Map(rep.results.map((r) => [r.checkId, r.check])).entries());
          const rows = rep.results.filter((r) => (!sev || r.severity === sev) && (!check || r.checkId === check));
          return (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Passed" value={rep.totals.pass} />
                <Stat label="Warnings" value={rep.totals.warn} />
                <Stat label="Failed" value={rep.totals.fail} />
              </div>
              <p className="text-xs text-muted">{rep.basis}</p>
              <Card>
                <div className="flex flex-wrap gap-2 border-b border-border p-3">
                  <Select value={sev} onChange={(e) => setSev(e.target.value as Severity | '')}><option value="">All results</option><option value="fail">Failed</option><option value="warn">Warnings</option><option value="pass">Passed</option></Select>
                  <Select value={check} onChange={(e) => setCheck(e.target.value)}><option value="">All checks</option>{checks.map(([id, name]) => <option key={id} value={id}>{id} · {name}</option>)}</Select>
                </div>
                <DataTable<ValidationResult> rows={rows} rowKey={(r) => r.id} pageSize={15}
                  columns={[
                    { key: 's', header: 'Result', render: (r) => <Badge tone={sevTone[r.severity]}>{r.severity}</Badge> },
                    { key: 'c', header: 'Check', render: (r) => <span className="text-xs"><span className="font-mono">{r.checkId}</span> {r.check}</span> },
                    { key: 't', header: 'Table / sheet', render: (r) => <span className="font-mono text-xs">{r.table}</span> },
                    { key: 'm', header: 'Detail', render: (r) => (
                      <div className="text-xs"><div>{r.message}</div>
                        {r.items.length > 0 && <details className="mt-1 text-muted"><summary className="cursor-pointer">Show {r.flagged > r.items.length ? `first ${r.items.length} of ${r.flagged}` : r.items.length} item(s)</summary><ul className="mt-1 space-y-0.5 font-mono text-[11px]">{r.items.map((i) => <li key={i}>{i}</li>)}</ul></details>}
                      </div>) },
                  ]} />
              </Card>
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}
