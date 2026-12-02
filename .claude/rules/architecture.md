---
paths:
  - "apps/**"
  - "packages/**"
  - "docs/architecture/**"
---

# Architecture boundaries

- Process boundaries: main (privileged) / preload (typed bridge only) / renderer (UI, no Node). Privileged APIs never appear in React components.
- Shared contracts (types and Zod schemas) live in `packages/shared`; both sides import them, neither duplicates them.
- Media never goes through the API host. Media uses the SFU; the API only issues scoped tokens.
- Start as a simple modular system. Add a package, service or dependency only with a written reason (ADR for significant ones).
- New dependencies need user approval and a version checked against current official docs.
- Keep the stack decisions in `docs/architecture/TECHNOLOGY_SELECTION.md` as the single reference; do not repeat versions elsewhere.
