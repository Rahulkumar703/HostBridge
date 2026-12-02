---
name: architecture-review
description: Review a proposed or implemented design against HostBridge requirements and architecture boundaries. Use after a design or before merging a structural change.
disable-model-invocation: true
context: fork
agent: architect
argument-hint: "<area, file or document to review>"
---

Review: $ARGUMENTS

Check against `requirement.md` and `docs/architecture/`:
- Does it satisfy the requirement IDs it claims to? Is anything missing or invented?
- Are process boundaries (main / preload / renderer) and the "no media through the API" rule respected?
- Scalability and reliability: concurrent screen shares, reconnection, cleanup, resource budgets (section 5).
- Simplicity: anything over-engineered or any unjustified new dependency or service?

Output: a verdict (approve / approve with changes / reject), then a short list of findings, each with severity, location and recommended fix. No full file dumps.
