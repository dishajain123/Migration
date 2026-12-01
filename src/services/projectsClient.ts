import type { ApiResult } from '@/types';
import { currentUserId } from './aiGateway';
import type { MigrationProject, ProjectFile, ProjectFileMeta, ProjectInput, ProjectSummary } from '@/types/project';

// Browser client for the gateway's project storage (server/src/projects). Always real HTTP: projects persist on the
// server, so there is no mock. The signed-in user id comes from the auth layer, like the AI gateway client.
const BASE = '/gateway/projects';

async function call<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  const started = performance.now();
  const meta = () => ({ simulated: false, requestId: '', latencyMs: Math.round(performance.now() - started) });
  const fail = (code: string, message: string): ApiResult<T> => ({ data: null, meta: meta(), error: { code, message } });
  const uid = currentUserId();
  if (!uid) return fail('UNAUTHENTICATED', 'Sign in first.');
  try {
    const res = await fetch(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-User': uid }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    try { return JSON.parse(text) as ApiResult<T>; } catch { return fail('GATEWAY_DOWN', 'The gateway is not reachable. Start it with "npm run gateway".'); }
  } catch (e) {
    return fail('GATEWAY_DOWN', `The gateway is not reachable (${e instanceof Error ? e.message : 'network error'}). Start it with "npm run gateway".`);
  }
}

export const projectsClient = {
  list: () => call<ProjectSummary[]>('GET', ''),
  get: (id: string) => call<ProjectSummary>('GET', `/${encodeURIComponent(id)}`),
  bundle: (id: string) => call<{ project: MigrationProject; files: ProjectFile[] }>('GET', `/${encodeURIComponent(id)}/bundle`),
  create: (input: ProjectInput) => call<ProjectSummary>('POST', '', input),
  update: (id: string, input: ProjectInput) => call<ProjectSummary>('PUT', `/${encodeURIComponent(id)}`, input),
  remove: (id: string) => call<{ removed: boolean }>('DELETE', `/${encodeURIComponent(id)}`),
  saveFile: (id: string, file: ProjectFile) => call<ProjectFileMeta>('PUT', `/${encodeURIComponent(id)}/files/${encodeURIComponent(file.id)}`, file),
  removeFile: (id: string, fileId: string) => call<{ removed: boolean }>('DELETE', `/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`),
};
