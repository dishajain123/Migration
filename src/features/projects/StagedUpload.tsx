import { Eye, FileUp, Replace, SlidersHorizontal, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge, Button, type Tone } from '@/components/ui';
import { findDuplicate, readProjectFiles, reprocess } from '@/services/projectFiles';
import type { FileCategory, FileStatus, ProjectFile, TabularConfig } from '@/types/project';
import { ColumnConfigDialog } from './ColumnConfigDialog';
import { FilePreviewDialog } from './FilePreviewDialog';

const STATUS: Record<FileStatus, { tone: Tone; label: string }> = {
  parsed: { tone: 'ok', label: 'Read' }, 'needs-config': { tone: 'warn', label: 'Choose columns' }, 'stored-only': { tone: 'neutral', label: 'Reference' }, error: { tone: 'bad', label: 'Cannot read' },
};

/** Files that define tables: used to decide whether a section has a usable data model. */
export const modelTables = (files: ProjectFile[]) => files.reduce((n, f) => n + (f.status === 'parsed' ? f.stats?.tables ?? 0 : 0), 0);

/**
 * A staged (not yet saved) group of files for one category. Files are read and validated in the browser the moment they are
 * added, so the user sees what was extracted before anything is stored. Nothing is executed. Duplicates (same content, or the
 * same name) are refused, including against the other sections of the form.
 */
export function StagedUpload({ category, files, others, onChange, accept, hint }: {
  category: FileCategory; files: ProjectFile[]; others: ProjectFile[]; onChange: (next: ProjectFile[]) => void; accept: string; hint: string;
}) {
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [configId, setConfigId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceId = useRef<string | null>(null);
  const byId = (id: string | null) => files.find((f) => f.id === id) ?? null;

  const add = async (list: File[], replacing?: string) => {
    if (!list.length) return;
    setBusy(true);
    const notes: string[] = [];
    let next = [...files];
    for (const file of list) {
      try {
        for (const pf of await readProjectFiles(file, category, replacing)) {
          const pool = [...next.filter((f) => f.id !== pf.id), ...others];
          const dup = findDuplicate(pool, pf.name, pf.hash);
          if (dup.sameContent) { notes.push(`${pf.name}: same content as "${dup.sameContent.name}", not added.`); continue; }
          if (dup.sameName) { notes.push(`${pf.name}: a file with this name was already added. Use Replace on it.`); continue; }
          next = replacing && next.some((f) => f.id === pf.id) ? next.map((f) => (f.id === pf.id ? pf : f)) : [...next, pf];
        }
      } catch (e) { notes.push(`${file.name}: ${e instanceof Error ? e.message : 'could not be read.'}`); }
    }
    onChange(next);
    setMessages(notes);
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void add(Array.from(e.dataTransfer.files)); }}
        className={`flex flex-col items-center gap-1 rounded-lg border-2 border-dashed p-4 text-center text-sm transition-colors ${drag ? 'border-primary bg-primarybg' : 'border-border'}`}
      >
        <FileUp size={18} className="text-muted" />
        <p>Drop files or <button type="button" className="text-primary underline" onClick={() => input.current?.click()}>browse</button></p>
        <p className="text-xs text-muted">{hint}</p>
        <input ref={input} type="file" multiple accept={accept} className="hidden" onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </div>
      {busy && <p className="text-xs text-muted" role="status">Reading files…</p>}
      {messages.length > 0 && <ul className="space-y-0.5 text-xs text-bad" role="alert">{messages.map((m) => <li key={m}>✕ {m}</li>)}</ul>}

      {files.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-start justify-between gap-2 p-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="break-all text-sm font-medium">{f.name}</span><Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge>
                  {f.stats && f.status === 'parsed' && <span className="text-[11px] text-muted">{f.stats.tables} tables · {f.stats.columns} columns · {f.stats.primaryKeys} PK · {f.stats.foreignKeys} FK</span>}</div>
                <div className="text-xs text-muted">{f.note}</div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button variant="outline" size="icon" aria-label={`Preview ${f.name}`} title="Preview" onClick={() => setPreviewId(f.id)}><Eye size={14} /></Button>
                {(f.format === 'csv' || f.format === 'tsv') && (category === 'source' || category === 'target') && <Button variant="outline" size="icon" aria-label={`Choose columns for ${f.name}`} title="Choose columns" onClick={() => setConfigId(f.id)}><SlidersHorizontal size={14} /></Button>}
                <Button variant="outline" size="icon" aria-label={`Replace ${f.name}`} title="Replace" onClick={() => { replaceId.current = f.id; replaceInput.current?.click(); }}><Replace size={14} /></Button>
                <Button variant="outline" size="icon" aria-label={`Remove ${f.name}`} title="Remove" onClick={() => onChange(files.filter((x) => x.id !== f.id))}><X size={14} /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <input ref={replaceInput} type="file" accept={accept} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; const id = replaceId.current; e.target.value = ''; if (file && id) void add([file], id); }} />

      <FilePreviewDialog
        file={byId(previewId)} onClose={() => setPreviewId(null)}
        load={async (id) => { const f = byId(id); return f ? { name: f.name, format: f.format, content: f.content, config: f.config, binary: f.binary } : null; }}
      />
      <ColumnConfigDialog
        file={byId(configId)} onClose={() => setConfigId(null)}
        load={async (id) => { const f = byId(id); return f ? { content: f.content, config: f.config, category: f.category } : null; }}
        onSave={async (cfg: TabularConfig) => {
          const f = byId(configId);
          if (!f) return 'File not found.';
          const next = reprocess(f, { config: cfg });
          if (next.status !== 'parsed') return next.note;
          onChange(files.map((x) => (x.id === f.id ? next : x)));
          return null;
        }}
      />
    </div>
  );
}
