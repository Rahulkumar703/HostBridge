# Security baseline verification (Phase H)

_2026-12-02. Scope: the Electron skeleton, API skeleton, shared package, local Docker setup and tooling as committed in Phase F plus Phase G. Product features are not built, so API, realtime and token items are **out of scope here and still open** (`docs/architecture/SECURITY_ARCHITECTURE.md` section 9)._

## 1. Method and evidence

| Check | How | Result |
|---|---|---|
| Independent review | `security-auditor` agent (Opus 5.5, read-only, static) following `.claude/skills/security-audit/SKILL.md` | Verdict "pass with fixes", 6 findings (section 2) |
| Behavior tests | Playwright smoke test, 6 tests, run against the dev build, the test-packaged exe and (for fuses) the hardened exe | All pass |
| Unit tests | Vitest: trust rules, CSP, path traversal, IPC schemas, room code | 50 tests pass in the workspace |
| Static scan | Script of 26 pattern checks (insecure flags, `ipcMain` placement, `eval`, `innerHTML`, `Tray`, secrets, key files, Docker port binding) | All pass |
| Dependencies | `pnpm audit` whole tree | 0 high after overrides; 2 moderate (`minimatch`, build tooling) |
| Fuses | `@electron/fuses read` on the built exe | See section 3 |

## 2. Reviewer findings and what was done

| # | Severity | Finding | Disposition |
|---|---|---|---|
| 1 | Medium | No Electron fuses set (packaged app would honor `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect`; no asar integrity) | **Fixed.** `electronFuses` in `electron-builder.yml`; read back from the exe; hardened exe launches; a test-only build keeps inspect on for Playwright |
| 2 | Low | `setWindowOpenHandler` opened `https:` links without a user action | **Fixed.** Handler only denies; no `shell.openExternal` anywhere; E2E proves `window.open` creates no window |
| 3 | Low | Only `will-navigate` was guarded; also used the deprecated `(event, url)` form | **Fixed.** `will-navigate`, `will-frame-navigate`, `will-redirect` use `details.url` with `trust.ts` |
| 4 | Low, unverified | `display-capture` allowed but no display-media handler exists | **Verified safe by test:** `getDisplayMedia` is not granted without a handler. Stays open until the one-time picker is built |
| 5 | Info | App link scheme has no parser yet | **Open** (feature not built). Also found in Phase H: electron-builder `protocols` is macOS only, so the Windows scheme must be registered at runtime; docs and config corrected |
| 6 | Info | IPC handlers were registered after the UI started loading (race) | **Fixed.** Handlers registered before `loadURL` |

Reviewer also noted no test read the effective web preferences; **added** (E2E now asserts `contextIsolation`, `sandbox`, `nodeIntegration`, `webSecurity` as applied). That check uses a method that exists at runtime but is missing from Electron's typings; it is confined to the test with a note.

## 3. Fuses on the real build (`pack:win`)

RunAsNode disabled, EnableNodeOptionsEnvironmentVariable disabled, EnableNodeCliInspectArguments disabled, EnableEmbeddedAsarIntegrityValidation enabled, OnlyLoadAppFromAsar enabled, GrantFileProtocolExtraPrivileges disabled. Cookie encryption is at its default (disabled); consider enabling it when cookies or persisted sessions are used.

## 4. Other findings from this phase

- Lint failed after Phase G because the new hook scripts (plain Node) were linted as project code; `.claude/**` is now excluded from ESLint.
- Earlier OSV check had covered only direct dependencies; `pnpm audit` on the full tree found 19 transitive advisories (fixed to 2 moderate, see `docs/development/SETUP.md`).

## 5. Not covered

Renderer behavior under attack beyond the tests above; the API, auth, token, rate-limit, LiveKit and database items (not built); dependency review of the lockfile beyond `pnpm audit`; behavior on a clean Windows 10 or 11 machine; code signing (Q-11); a secrets scan of full Git history with a dedicated tool; any penetration test. **This is a baseline for the skeleton, not an audit of the product.**
