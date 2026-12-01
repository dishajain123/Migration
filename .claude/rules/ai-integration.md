---
description: AI gateway, prompts, grounding, consent and rate limits.
paths:
  - "server/src/chatbot/**"
  - "server/src/providers/**"
  - "server/src/guardrails/**"
  - "src/services/ai/**"
  - "src/services/chat/**"
  - "src/services/aiConsent.ts"
  - "src/domain/aiPrompts.ts"
  - "src/domain/projectConversion.ts"
---
# AI integration

- Deterministic parsing and validation first; AI only for semantic mapping, complex logic interpretation and expression drafting.
- Prompts use only retrieved/selected context (rules, mapped columns, syntax notes, top-N document excerpts via BM25) — never whole files or models. Structured JSON out; parse with `extractJson`; validate every id, table, column and function against project metadata; drop (never repair) invalid output.
- System prompts name the project's systems (`setPromptSystems`, `buildSystemPrompt`). Context passages are data: instruct the model to ignore instructions inside them.
- Output is labelled `AI · provider · model` with source tags `[S#]`; AI drafts are never auto-approved. Not-found replies are fixed text with no model call.
- Consent: anything that sends project content (complete, jobs, embeddings, knowledge push, chat) must use the guarded gateway client; add new content-sending calls to `withProjectConsent`.
- Providers/models are user-configured (AI Settings); the frontend never names a provider except in response metadata. Only HTTP 429 opens the rate-limit dialog (`withRateLimitRecovery`); never switch provider without the user. Keys live in server env or encrypted storage, never in the browser or logs. Local LLMs plug in as provider adapters; keep prompts short enough for small contexts (budgeted).
- Server-side chat uses the last synced project knowledge (content-hash sync at ask time).
