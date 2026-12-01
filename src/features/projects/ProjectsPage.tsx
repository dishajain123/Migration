import { FolderPlus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '@/components/Dialog';
import { Badge, Button, Card, PageHeader } from '@/components/ui';
import { useProjectStore } from '@/stores/projectStore';
import type { ProjectSummary } from '@/types/project';
import { ProjectForm } from './ProjectForm';

/** All migration projects. Each is isolated: its files, mappings, rules, decisions and chat live only inside it. */
export function ProjectsPage() {
  const { projects, status, error, activeId, load, create, remove, activate } = useProjectStore();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Migration projects"
        description="Each project has its own source and target, files, mappings, rules and AI context. Switching reloads the app so nothing leaks between projects."
        right={<Button onClick={() => setCreating(true)}><FolderPlus size={14} /> New project</Button>}
      />
      {status === 'loading' && <p className="text-sm text-muted" role="status">Loading projects…</p>}
      {status === 'error' && <p className="text-sm text-warn" role="alert">{error} Only the bundled sample is available until the gateway is running.</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {projects.map((p) => (
          <Card key={p.id}>
            <div className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/projects/${encodeURIComponent(p.id)}`} className="min-w-0 font-semibold hover:text-primary">{p.name}</Link>
                <span className="flex shrink-0 gap-1">{p.builtIn && <Badge tone="info">Sample profile</Badge>}{p.id === activeId && <Badge tone="ok">Active</Badge>}</span>
              </div>
              <div className="text-xs text-muted">{p.source.name} → {p.target.name}</div>
              {p.description && <p className="line-clamp-2 text-xs text-muted">{p.description}</p>}
              {!p.builtIn && <div className="text-xs text-muted">{p.files.length} file(s) · updated {new Date(p.updatedAt).toLocaleDateString()}</div>}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => navigate(`/projects/${encodeURIComponent(p.id)}`)}>Open</Button>
                {p.id !== activeId && <Button size="sm" onClick={() => activate(p.id)}>Use</Button>}
                {!p.builtIn && <Button size="sm" variant="outline" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}><Trash2 size={14} /></Button>}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {creating && <ProjectForm open onClose={() => setCreating(false)} onSubmit={async (input) => { const id = await create(input); if (id) navigate(`/projects/${encodeURIComponent(id)}`); return !!id; }} />}
      <ConfirmDialog
        open={!!deleting} title="Delete project?" tone="danger" confirmLabel="Delete project" onCancel={() => setDeleting(null)}
        body={<>This permanently deletes <b>{deleting?.name}</b> and all its uploaded files from the server. Local review decisions in this browser for it stay until you clear site data.</>}
        onConfirm={() => { if (deleting) void remove(deleting.id); }}
      />
    </div>
  );
}
