import type { ApiResult } from '@/types';
import type { AiGatewayClient } from './aiGateway';
import { loadActiveProject } from './projectData';

const MESSAGE = 'This project does not allow sending its content to an AI provider. Turn on "Allow sending project content to the AI provider" in the project settings (Projects → Edit) to use AI features.';

/** Null when AI may use the active project's content; otherwise the error to return. The bundled sample is public data and always allowed. */
async function consentError(): Promise<ApiResult<never> | null> {
  const ctx = await loadActiveProject().catch(() => null);
  if (!ctx || ctx.builtIn || ctx.project.allowAiContext) return null;
  return { data: null, meta: { simulated: false, requestId: '', latencyMs: 0 }, error: { code: 'CONSENT_REQUIRED', message: MESSAGE } };
}

/**
 * Wraps the gateway client used by the AI features (agent insights, mapping jobs, rule conversion, chatbot) so nothing
 * from a project is sent to a provider unless the project's owner explicitly allowed it. Provider settings, model
 * lists and stored decisions are not project content and pass straight through.
 */
export function withProjectConsent(gw: AiGatewayClient): AiGatewayClient {
  return {
    ...gw,
    async complete(req) { return (await consentError()) ?? gw.complete(req); },
    async createJob(req) { return (await consentError()) ?? gw.createJob(req); },
    async embed(texts) { return (await consentError()) ?? gw.embed(texts); },
    async pushKnowledge(hash, chunks) { return (await consentError()) ?? gw.pushKnowledge(hash, chunks); },
    async chatStream(req, onEvent, signal) { return (await consentError()) ?? gw.chatStream(req, onEvent, signal); },
  };
}
