---
description: How to verify a change. Always relevant.
---
# Verification

1. `npm run typecheck` (tsc for web + server), then `npm test` (vitest) for touched domain/server code, `npm run build` before declaring a feature done. Existing tests are regression coverage: do not delete them to simplify.
2. Domain logic that is hard to test through the UI: run a temporary script with `npx tsx` against both the CrisMAC→TRAQ sample and a structurally different pair (e.g. DDL + mapping CSV); delete the script afterwards.
3. UI changes: exercise the changed control in the browser with the sample project and a generic project.
4. If a command cannot run (blocked shell, no network), say exactly which checks were not run; never imply success. Editor diagnostics are not a substitute for `tsc`.
5. Report concisely: what changed, what was verified, what remains.
