import { DOCS } from '@/data/docs';
import { PLATFORM_GUIDE } from '@/data/platformGuide';
import { buildKnowledge } from '@/domain/knowledge';
import { traceAll } from '@/domain/procTrace';
import type { DocInput, KnowledgeChunk } from '@/types';
import type { ProjectFile } from '@/types/project';
import { loadActiveProject, onProjectDataInvalidated } from '../projectData';
import { getProcSources } from '../procSource';
import { getWorkbook } from '../workbookSource';

/** cyrb53: small, fast, non-cryptographic content hash. Only used to detect "knowledge changed". */
export function hashChunks(chunks: KnowledgeChunk[]): string {
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  for (const c of chunks) {
    const s = `${c.id}\u0000${c.title}\u0000${c.text}\u0001`;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

let cached: Promise<{ chunks: KnowledgeChunk[]; hash: string }> | null = null;
onProjectDataInvalidated(() => { cached = null; });

/** Uploaded text documents (documentation, context, business rules, templates) become retrievable passages. Content is data, never instructions. */
function uploadedDocs(files: ProjectFile[]): DocInput[] {
  const TEXT = new Set(['text', 'markdown', 'yaml', 'xml', 'json']);
  const SYNTAX_TEXT = new Set([...TEXT, 'csv', 'tsv', 'sql']);
  return files
    .filter((f) => !f.binary && f.status !== 'error' && (f.category === 'target-syntax' ? SYNTAX_TEXT.has(f.format) : TEXT.has(f.format) && ['documentation', 'context', 'business-rules', 'output-template'].includes(f.category)))
    // Target-syntax files get their own prefix so conversion retrieval can rank them first.
    .map((f) => ({ file: `${f.category === 'target-syntax' ? 'syntax' : 'uploads'}/${f.name}`, content: f.content }));
}

/**
 * Everything the chatbot may know about the ACTIVE project, built from the same selectors the agents use: normalized
 * tables/columns/relationships, lineage and mappings, procedure SQL and traces, business rules and uploaded documents.
 * The bundled docs and platform guide describe the CrisMAC -> TRAQ sample, so only that profile includes them.
 */
export function getKnowledge(): Promise<{ chunks: KnowledgeChunk[]; hash: string }> {
  cached ??= (async () => {
    const ctx = await loadActiveProject();
    const model = await getWorkbook();
    const procs = await getProcSources().catch(() => []);
    const sample = ctx.project.profileId === 'crismac-traq';
    const chunks = buildKnowledge(model, {
      docs: sample ? DOCS : uploadedDocs(ctx.files), platform: sample ? PLATFORM_GUIDE : [], procs, traces: traceAll(model, procs),
      project: sample ? undefined : { source: ctx.project.source.name, target: ctx.project.target.name, sourceTech: ctx.project.source.technology, targetTech: ctx.project.target.technology, objectives: ctx.project.objectives },
    });
    return { chunks, hash: hashChunks(chunks) };
  })().catch((e) => { cached = null; throw e; });
  return cached;
}
