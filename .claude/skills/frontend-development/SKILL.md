---
name: frontend-development
description: Build or change UI for the platform (screens, components, stores, themes). Use when creating or editing anything under src/features, src/components or src/stores.
---
- Follow `.claude/rules/frontend.md` and `architecture.md`. New screen = route in `App.tsx`, nav entry in `Layout.tsx`, feature folder, service call via `useAsync`, store only for state that outlives the page.
- Reuse `ui.tsx` primitives (`Card`, `DataTable`, `AsyncView`, `Badge`, `Tabs`, `Stat`, `PageHeader`), `Dialog`/`ConfirmDialog`, `ExportMenu`, `InfoTip`.
- Persisted stores must use `scopedKey('name')` so projects stay isolated. Names of systems via `useActiveProject()`.
- Large tables are paginated; long operations show progress and can fail visibly.
- Verify: `npm run typecheck`, `npm run build`, click every control in the changed screen.
