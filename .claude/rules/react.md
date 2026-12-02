---
paths:
  - 'apps/desktop/src/renderer/**'
---

# React and renderer rules

- Function components and hooks. Local state first; add shared state only when two distant components need it.
- Talk to the main process only through `window.hostbridge` (typed by `HostBridgeApi` in `packages/shared`). Never import `electron`, Node modules or `ipcRenderer`.
- **CSP-safe markup:** no inline `style` attributes, no inline scripts, no `dangerouslySetInnerHTML`, no `eval`. Style with Tailwind classes.
- **Accessibility:** real buttons and labels, keyboard operable, visible focus, contrast, `role="alert"` for errors. The mic, camera and share state must be clear in the UI with a stop control for each (FR-11, only while the window is visible).
- **Performance:** avoid needless re-renders; do not attach or decode video that is not visible; do not poll; lazy-load features that are not on the first screen.
- **Errors:** show a clear message and a next step; never a raw error string from the main process or the server.
- **Tests:** Testing Library with `// @vitest-environment jsdom` at the top of the test file; set `window.hostbridge` with a fake; test behavior, not implementation.
- Check React and library docs (Context7) for the installed version before using an API.
