---
name: plan-feature
description: Plan a HostBridge feature before coding. Use when starting any new feature or significant change.
disable-model-invocation: true
argument-hint: "<feature or requirement ID>"
---

Plan the feature: $ARGUMENTS

1. Read the relevant part of `requirement.md` and any matching docs in `docs/product/`. Inspect only the existing code that is affected.
2. Check current official docs (Context7) for any library or API involved.
3. Produce a short plan with these headings:
   - **Goal** and requirement IDs covered
   - **Approach** (files and modules touched, process boundaries respected)
   - **Dependencies** (new ones need user approval)
   - **Risks and open questions**
   - **Acceptance criteria** (testable)
   - **Test plan** (unit / integration / E2E, smallest useful set)
   - **Which agent does what** (no more than 2 or 3 in parallel; no overlapping files)
4. Ask the user to approve before any implementation if the plan changes architecture, adds infrastructure, or adds cost.

Keep the output under about one page.
