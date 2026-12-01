import { useEffect, useMemo, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { Button, Select } from '@/components/ui';
import { FIELDS, inferTabular, PURPOSE_LABEL, readRows } from '@/domain/ingest/tabular';
import type { ProjectFileMeta, TabularConfig, TabularPurpose } from '@/types/project';

const PURPOSES: TabularPurpose[] = ['schema', 'mapping', 'rules'];

/** Lets the user say what a CSV is when it could not be recognised: its purpose, header row and which header holds which field. */
export function ColumnConfigDialog({ file, load, onClose, onSave }: {
  file: Pick<ProjectFileMeta, 'id' | 'name'> | null;
  /** Content of the file (from the server for saved files, from memory for staged ones). */
  load: (fileId: string) => Promise<{ content: string; config?: TabularConfig; category: string } | null>;
  onClose: () => void; onSave: (config: TabularConfig) => Promise<string | null>;
}) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [purpose, setPurpose] = useState<TabularPurpose>('mapping');
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file) return;
    let alive = true;
    setRows(null); setLoadError(null); setSaveError(null);
    load(file.id).then((f) => {
      if (!alive) return;
      if (!f) { setLoadError('The file could not be loaded.'); return; }
      const parsed = readRows(f.content);
      setRows(parsed);
      const guess = f.config ?? inferTabular(parsed) ?? null;
      setPurpose(guess?.purpose ?? (f.category === 'mapping' ? 'mapping' : f.category === 'business-rules' ? 'rules' : 'schema'));
      setHeaderRow(guess?.headerRow ?? 0);
      setColumns(guess?.columns ?? {});
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  const header = useMemo(() => rows?.[headerRow] ?? [], [rows, headerRow]);
  const fields = FIELDS[purpose];
  const missing = fields.filter((f) => f.required && !columns[f.key]);

  const submit = async () => {
    setBusy(true);
    const err = await onSave({ purpose, headerRow, columns: Object.fromEntries(Object.entries(columns).filter(([k, v]) => v && fields.some((f) => f.key === k))) });
    setBusy(false);
    if (err) setSaveError(err); else onClose();
  };

  return (
    <Dialog
      open={!!file} onClose={onClose} size="lg" title={`Choose columns: ${file?.name ?? ''}`}
      description="Tell the app what this file contains. Nothing is assumed: only the columns you pick are read."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={() => void submit()} disabled={!rows || missing.length > 0 || busy}>{busy ? 'Saving…' : 'Save and reprocess'}</Button></>}
    >
      <div className="space-y-4 px-5 py-4 text-sm">
        {loadError && <p className="text-bad">{loadError}</p>}
        {!rows && !loadError && <p className="text-muted">Loading…</p>}
        {rows && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs"><span className="mb-1 block font-medium">This file is a</span>
                <Select value={purpose} onChange={(e) => { setPurpose(e.target.value as TabularPurpose); setColumns({}); }}>
                  {PURPOSES.map((p) => <option key={p} value={p}>{PURPOSE_LABEL[p]}</option>)}
                </Select>
              </label>
              <label className="text-xs"><span className="mb-1 block font-medium">Header row</span>
                <Select value={headerRow} onChange={(e) => { setHeaderRow(Number(e.target.value)); setColumns({}); }}>
                  {rows.slice(0, 10).map((_, i) => <option key={i} value={i}>Row {i + 1}</option>)}
                </Select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((f) => (
                <label key={f.key} className="text-xs"><span className="mb-1 block font-medium">{f.label}{f.required && <span className="text-bad"> *</span>}</span>
                  <Select value={columns[f.key] ?? ''} onChange={(e) => setColumns({ ...columns, [f.key]: e.target.value })}>
                    <option value="">{f.required ? 'Choose a column…' : '(not in this file)'}</option>
                    {header.filter(Boolean).map((h, i) => <option key={`${h}:${i}`} value={h}>{h}</option>)}
                  </Select>
                </label>
              ))}
            </div>
            <div>
              <div className="mb-1 text-xs font-medium">Preview (first rows)</div>
              <div className="overflow-auto rounded-md border border-border">
                <table className="w-full text-xs"><tbody>
                  {rows.slice(0, 6).map((r, i) => (
                    <tr key={i} className={i === headerRow ? 'bg-primarybg font-medium' : i < headerRow ? 'text-muted' : ''}>
                      {r.slice(0, 10).map((c, j) => <td key={j} className="max-w-[12rem] truncate border-b border-border px-2 py-1">{c}</td>)}
                    </tr>
                  ))}
                </tbody></table>
              </div>
            </div>
            {saveError && <p className="text-bad">{saveError}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}
