---
name: ui-review
description: Review HostBridge screens against the design system (minimal, rounded, black and white) and the accessibility basics, using real screenshots. Use after any UI change.
disable-model-invocation: true
argument-hint: '<screen or component, or "all">'
---

UI review of: $ARGUMENTS

1. Read `docs/development/DESIGN_SYSTEM.md` and `.claude/rules/ui-design.md`.
2. **Look at the real thing.** Build (`pnpm --filter @hostbridge/desktop build`), start the app with Playwright's Electron launcher (see `apps/desktop/e2e-call/helpers.ts`), take screenshots of the join screen, the call screen (two instances with fake media; services must be running) and any error state you changed, and view the images. Do not review from the code alone.
3. **Check, with evidence:**
   - Only tokens and component classes are used (grep the changed files for hex colors, `slate-`, `sky-`, `gray-`, inline `style`).
   - Black, white and muted only; red and amber appear only with words; nothing relies on color alone.
   - Rounded shapes everywhere (cards, fields, pills); one primary action per view area; spacing is generous and consistent.
   - Contrast of any new text color on its background (compute it); focus ring visible when tabbing; keyboard operation of every control.
   - Labels, roles and `aria-*` intact; one `role="status"` per view; errors in plain language.
   - Window sizes: the minimum size (640 x 420) and a large size both look right; nothing is cut off.
4. **Output**, concise: a verdict (matches / minor fixes / does not match), a list of findings with `file:line` and the fix, the screenshots you looked at (paths), and what you did not check. Fix small issues directly if asked; otherwise report them.
