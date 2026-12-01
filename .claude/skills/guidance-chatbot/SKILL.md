---
name: guidance-chatbot
description: Extend or debug the project-aware RAG chatbot (knowledge chunks, retrieval, prompts, guardrails, providers, rate-limit flow, voice). Use when adding knowledge, changing answers or retrieval, or touching the chat UI.
---
- Flow: browser builds `KnowledgeChunk[]` for the ACTIVE project (`domain/knowledge.ts` via `services/chat/knowledgeSource.ts`: model, mappings, procedures, rules, uploaded docs; sample adds docs + platform guide) → hash-sync to gateway at ask time → `POST /gateway/chat` (input guardrails → `chatbot/orchestrator.ts` → `retrieval/hybrid.ts` BM25 + exact names + embeddings when keyed → `chatbot/prompt.ts` with the project's system names → provider stream → output guardrails).
- Add knowledge: a builder in `knowledge.ts` (self-contained text, exact `entities`, `sources` with file/row/route); system names via the module-level `N`; sample-only chunks gated on `N.sample`. Do not special-case answers.
- Grounding rules live in `server/src/chatbot/prompt.ts`; keep `[S#]` citations and "Not provided in …" phrasing in step with `guardrails/outputGuardrails.ts`.
- Consent: `withProjectConsent` blocks knowledge push and chat unless the project allows AI context. Only 429 opens the rate-limit dialog.
- Chat history is per project (`scopedKey`) and session-only. Voice (Web Speech) is a layer over the same send path.
- Tests: `server/src/chat.test.ts`, `server/src/guardrails/guardrails.test.ts`, `src/domain/chat.test.ts`.
