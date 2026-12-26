---
paths:
  - 'apps/desktop/src/renderer/**'
---

# UI design rules

Guide: `docs/development/DESIGN_SYSTEM.md` (decision D-18, replaces D-14: Google Meet layout, CRED-style dark look with a gold accent). Tokens and component classes are in `apps/desktop/src/renderer/src/index.css`.

- **Use the tokens and the component classes** (`card`, `field`, `btn btn-primary|secondary|danger`, `pill`, `dot`). Do not hard-code hex colors, slate/sky/gray palettes or one-off radii in components. A new need becomes a token or class in `index.css` first.
- **Near-black surfaces, cream text, one gold `accent`.** Red (`danger`) and amber (`warn`) stay for trouble, always with words. Raised shadows and the gold gradient come from tokens/classes only (`shadow-raised`, `btn-primary`, `ctl-glass`). Icons are inline SVG in `components/Icons.tsx`; no images.
- **Rounded:** cards `rounded-card`, fields `rounded-field`, buttons and chips fully round.
- **One primary action** per view area. State is shown with shape and words (filled vs outlined, dot vs ring), never color alone.
- **Keep it quiet:** generous spacing, few words, plain language, no jargon in anything the user reads.
- Keep the accessibility basics from the guide (visible focus ring, labels, `role="alert"` for errors, one `role="status"` per view, `aria-pressed` on toggles). Do not change a label or role that a test relies on without updating the test.
- No inline `style`, no external fonts or images (the CSP forbids them).
- After a UI change, look at it: build, run the app, screenshot, and check both the join screen and the call screen (`/ui-review`).
