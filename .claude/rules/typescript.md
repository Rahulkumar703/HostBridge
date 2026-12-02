---
paths:
  - '**/*.ts'
  - '**/*.tsx'
  - '**/*.mts'
---

# TypeScript rules

Tooling enforces strict mode, ESLint and Prettier; these are the habits behind them.

- No `any` (lint error). Use `unknown` plus a Zod parse at every boundary: IPC, HTTP, files, environment.
- `import type` for types. Prefer string unions over `enum`. Avoid default exports except React components, config files and the API app.
- Types and schemas used by more than one package live in `packages/shared`; derive types with `z.infer`, never write both by hand.
- No `console.*` in app code (the API dev entry is the exception); use the logging approach for that package.
- Keep modules small and pure where possible: put logic in functions that need no Electron or DOM so they are easy to unit test (see `trust.ts`, `app-path.ts`).
- `async`/`await` over raw promises; handle rejections; no floating promises (`void` only when fire-and-forget is intended).
- Renderer code never imports `electron` or Node modules. Main and preload code never imports React.
- Exact dependency versions only; do not add packages without approval (`docs/architecture/DEPENDENCY_UPGRADE_POLICY.md`).
- Formatting is automatic (Prettier); do not hand-format or fight the formatter.
