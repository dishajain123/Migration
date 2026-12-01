import { Eye, FileUp, RefreshCw, Replace, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/Dialog';
import { Badge, Button, Card, CardHeader, Select, type Tone } from '@/components/ui';
import { suggestCategory } from '@/services/projectFiles';
import { projectsClient } from '@/services/projectsClient';
import { useProjectStore, type UploadOutcome } from '@/stores/projectStore';
import { FILE_CATEGORIES, FILE_CATEGORY_LABEL, type FileCategory, type FileStatus, type ProjectFileMeta, type TabularConfig } from '@/types/project';
import { ColumnConfigDialog } from './ColumnConfigDialog';
import { FilePreviewDialog } from './FilePreviewDialog';

const STATUS: Record<FileStatus, { tone: Tone; label: string }> = {
  parsed: { tone: 'ok', label: 'Parsed' }, 'needs-config': { tone: 'warn', label: 'Needs columns' }, 'stored-only': { tone: 'neutral', label: 'Context only' }, error: { tone: 'bad', label: 'Error' },
};
const ACCEPT = '.csv,.tsv,.sql,.ddl,.json,.xml,.yaml,.yml,.txt,.md,.markdown,.xlsx,.xlsm,.pdf';
const size = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const tabular = (f: ProjectFileMeta) => f.format === 'csv' || f.format === 'tsv';

/** Upload, categorise, configure, replace, reprocess and delete a project's files. All parsing is text-only; nothing is executed. */
export function FileManager({ projectId, files }: { projectId: string; files: ProjectFileMeta[] }) {
  const { upload, setCategory, configure, reprocessFile, removeFile } = useProjectStore();
  const [category, setCat] = useState<FileCategory>('source');
  const [auto, setAuto] = useState(true);
  const [outcomes, setOutcomes] = useState<UploadOutcome[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [configFor, setConfigFor] = useState<ProjectFileMeta | null>(null);
  const [deleting, setDeleting] = useState<ProjectFileMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewFor, setPreviewFor] = useState<ProjectFileMeta | null>(null);
  const loadFull = async (fileId: string) => (await projectsClient.bundle(projectId)).data?.files.find((x) => x.id === fileId) ?? null;
  const input = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<ProjectFileMeta | null>(null);

  const run = async (list: File[]) => {
    if (!list.length) return;
    setBusy(true); setError(null);
    const results: UploadOutcome[] = [];
    for (const f of list) results.push(...await upload(projectId, [f], auto ? suggestCategory(f.name) : category));
    setOutcomes(results);
    setBusy(false);
  };
  const act = async (fn: () => Promise<string | null>) => { setBusy(true); setError(await fn()); setBusy(false); };

  return (
    <Card>
      <CardHeader title="Project files" subtitle="Originals are stored for traceability. Uploaded documents are data, never instructions, and SQL is never executed." />
      <div className="space-y-3 p-4">
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void run(Array.from(e.dataTransfer.files)); }}
          className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-5 text-center text-sm transition-colors ${drag ? 'border-primary bg-primarybg' : 'border-border'}`}
        >
          <FileUp size={20} className="text-muted" />
          <p>Drop files here or <button type="button" className="text-primary underline" onClick={() => input.current?.click()}>browse</button></p>
          <p className="text-xs text-muted">CSV, TSV, Excel (each sheet becomes a file), SQL/DDL, JSON, XML, YAML, TXT, Markdown. PDFs are stored but cannot be read: upload their text.</p>
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
            <label className="flex items-center gap-1"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Suggest category from file name</label>
            {!auto && <Select value={category} onChange={(e) => setCat(e.target.value as FileCategory)} aria-label="Category for uploaded files">{FILE_CATEGORIES.map((c) => <option key={c} value={c}>{FILE_CATEGORY_LABEL[c]}</option>)}</Select>}
          </div>
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { void run(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </div>

        {busy && <p className="text-xs text-muted" role="status">Working…</p>}
        {error && <p className="text-xs text-bad" role="alert">{error}</p>}
        {outcomes.length > 0 && (
          <ul className="space-y-0.5 text-xs" aria-label="Upload results">
            {outcomes.map((o, i) => <li key={`${o.name}:${i}`} className={o.ok ? 'text-ok' : 'text-bad'}>{o.ok ? '✓' : '✕'} {o.name}: {o.message}</li>)}
          </ul>
        )}

        {files.length === 0 ? <p className="py-4 text-center text-sm text-muted">No files yet. Upload the source and target data models to begin.</p> : (
          <div className="overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface2 text-left text-xs text-muted"><tr><th className="px-3 py-2">File</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th></tr></thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.id} className="border-t border-border align-top">
                    <td className="px-3 py-2"><div className="font-medium break-all">{f.name}</div><div className="text-xs text-muted">{f.format.toUpperCase()} · {size(f.size)}</div><div className="mt-0.5 text-xs text-muted">{f.note}</div></td>
                    <td className="px-3 py-2">
                      <Select value={f.category} aria-label={`Category of ${f.name}`} onChange={(e) => void act(() => setCategory(projectId, f.id, e.target.value as FileCategory))}>
                        {FILE_CATEGORIES.map((c) => <option key={c} value={c}>{FILE_CATEGORY_LABEL[c]}</option>)}
                      </Select>
                    </td>
                    <td className="px-3 py-2"><Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge></td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="icon" aria-label={`Preview ${f.name}`} title="Preview what was read" onClick={() => setPreviewFor(f)}><Eye size={14} /></Button>
                        {tabular(f) && <Button variant="outline" size="icon" aria-label={`Choose columns for ${f.name}`} title="Choose columns" onClick={() => setConfigFor(f)}><SlidersHorizontal size={14} /></Button>}
                        <Button variant="outline" size="icon" aria-label={`Reprocess ${f.name}`} title="Reprocess" onClick={() => void act(() => reprocessFile(projectId, f.id))}><RefreshCw size={14} /></Button>
                        <Button variant="outline" size="icon" aria-label={`Replace ${f.name}`} title="Replace with a new version" onClick={() => { replaceTarget.current = f; replaceInput.current?.click(); }}><Replace size={14} /></Button>
                        <Button variant="outline" size="icon" aria-label={`Delete ${f.name}`} title="Delete" onClick={() => setDeleting(f)}><Trash2 size={14} /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <input
          ref={replaceInput} type="file" accept={ACCEPT} className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]; const target = replaceTarget.current; e.target.value = '';
            if (!file || !target) return;
            setBusy(true);
            void upload(projectId, [file], target.category, { replaceId: target.id }).then((r) => { setOutcomes(r); setBusy(false); });
          }}
        />
      </div>
      <ColumnConfigDialog
        file={configFor} onClose={() => setConfigFor(null)} load={loadFull}
        onSave={(cfg: TabularConfig) => configure(projectId, configFor?.id ?? '', cfg)}
      />
      <FilePreviewDialog file={previewFor} onClose={() => setPreviewFor(null)} load={async (id) => { const f = await loadFull(id); return f ? { name: f.name, format: f.format, content: f.content, config: f.config, binary: f.binary } : null; }} />
      <ConfirmDialog
        open={!!deleting} title="Delete file?" tone="danger" confirmLabel="Delete" onCancel={() => setDeleting(null)}
        body={<>Remove <b>{deleting?.name}</b> from this project. Mappings and rules that came from it disappear from the project model; decisions you made about them are kept but may become stale.</>}
        onConfirm={() => { if (deleting) void act(async () => ((await removeFile(projectId, deleting.id)) ? null : 'Could not delete the file.')); }}
      />
    </Card>
  );
}
