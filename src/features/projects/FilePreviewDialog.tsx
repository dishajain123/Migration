import { useEffect, useMemo, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { Badge, Button } from '@/components/ui';
import { extractSchema, type ExtractedSchema } from '@/domain/ingest/schema';
import type { FileFormat, TabularConfig } from '@/types/project';

export interface PreviewContent { name: string; format: FileFormat; content: string; config?: TabularConfig; binary: boolean }

/** What was actually read from a file: tables, columns, types, nullability and keys for data models; the raw text for everything else. */
export function FilePreviewDialog({ file, load, onClose }: {
  file: { id: string; name: string } | null; load: (fileId: string) => Promise<PreviewContent | null>; onClose: () => void;
}) {
  const [data, setData] = useState<PreviewContent | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return;
    let alive = true;
    setData(null); setFailed(false); setOpen(null);
    load(file.id).then((d) => { if (!alive) return; if (d) setData(d); else setFailed(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  const schema: ExtractedSchema | null = useMemo(() => (data && !data.binary ? extractSchema(data) : null), [data]);
  const fksOf = (table: string, column: string) => schema?.foreignKeys.filter((f) => f.fromTable === table && f.fromColumn === column) ?? [];

  return (
    <Dialog open={!!file} onClose={onClose} size="lg" title={`Preview: ${file?.name ?? ''}`} description={schema ? `${schema.tables.length} table(s) read from this file.` : 'This file does not define a data model; its text is shown as stored.'}
      footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      <div className="space-y-2 px-5 py-4 text-sm">
        {failed && <p className="text-bad">The file could not be loaded.</p>}
        {!data && !failed && <p className="text-muted">Loading…</p>}
        {data && data.binary && <p className="text-muted">Binary file, kept for traceability. Not shown.</p>}
        {schema && (
          <>
            {schema.warnings.length > 0 && <ul className="rounded-md border border-warn bg-warnbg p-2 text-xs text-warn">{schema.warnings.slice(0, 6).map((w) => <li key={w}>{w}</li>)}</ul>}
            {schema.tables.map((t) => (
              <div key={t.name} className="rounded-md border border-border">
                <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left" aria-expanded={open === t.name} onClick={() => setOpen(open === t.name ? null : t.name)}>
                  <span className="font-mono text-xs font-medium">{t.name}</span>
                  <span className="flex gap-1.5 text-[11px] text-muted">{t.columns.length} columns{t.primaryKey.length > 0 && <Badge tone="info">PK {t.primaryKey.join(', ')}</Badge>}</span>
                </button>
                {open === t.name && (
                  <table className="w-full border-t border-border text-xs">
                    <thead className="bg-surface2 text-left text-muted"><tr><th className="px-3 py-1">Column</th><th className="px-3 py-1">Type</th><th className="px-3 py-1">Null</th><th className="px-3 py-1">Keys</th></tr></thead>
                    <tbody>
                      {t.columns.map((c) => (
                        <tr key={c.name} className="border-t border-border">
                          <td className="px-3 py-1 font-mono">{c.name}</td>
                          <td className="px-3 py-1 font-mono">{c.dataType || '—'}</td>
                          <td className="px-3 py-1">{c.nullable === null ? '—' : c.nullable ? 'NULL' : 'NOT NULL'}</td>
                          <td className="px-3 py-1"><span className="flex flex-wrap gap-1">
                            {t.primaryKey.some((p) => p.toLowerCase() === c.name.toLowerCase()) && <Badge tone="info">PK</Badge>}
                            {fksOf(t.name, c.name).map((f) => <Badge key={`${f.toTable}.${f.toColumn}`} tone="primary">FK → {f.toTable}.{f.toColumn}</Badge>)}
                          </span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </>
        )}
        {data && !data.binary && !schema && <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-surface2 p-2 font-mono text-[11px]">{data.content.slice(0, 6000)}{data.content.length > 6000 ? '\n… (truncated)' : ''}</pre>}
      </div>
    </Dialog>
  );
}
