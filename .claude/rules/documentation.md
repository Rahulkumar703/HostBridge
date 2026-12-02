# Documentation rules

- `requirement.md` is the original source of truth. Never edit or overwrite it; put detail and changes in `docs/`.
- Mark every statement as one of: original requirement, recommendation, or decision. Cite requirement IDs (F1, section 5.1).
- Never describe planned architecture as implemented.
- Versions, APIs and configuration come from current official docs (Context7 first), not memory. Record the source URL and date.
- Significant decisions get an ADR in `docs/architecture/decisions/` (one file per decision: context, decision, alternatives, consequences).
- Keep `docs/PROJECT_STATUS.md` short and current: done, in progress, next, blockers.
- Use Mermaid for diagrams. Write for a beginner: plain words, define jargon once.
