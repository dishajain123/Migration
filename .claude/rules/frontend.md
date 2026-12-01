---
description: UI conventions for screens and shared components.
paths:
  - "src/features/**"
  - "src/components/**"
  - "src/hooks/**"
---
# Frontend

- Use the primitives in `components/ui.tsx` and `Dialog.tsx` (MUI-backed) with Tailwind layout classes; colours come from CSS variables; support dark/light, responsive layouts and keyboard/ARIA basics. Motion only on `transform`/`opacity`, reduced motion honoured.
- Every async view: loading, error, empty, success (`AsyncView`). Every visible control works or is removed. No hard-coded system names: `const { sourceName, targetName, builtIn } = useActiveProject()`; sample-only tabs/columns render only when `builtIn`.
- Label origin: `Badge`/`OriginBadge` for workbook/derived/Simulated/AI. Confirm destructive actions with `ConfirmDialog`.
- Screens that change: update `src/data/platformGuide.ts` (chatbot's app guide) for the sample profile.
