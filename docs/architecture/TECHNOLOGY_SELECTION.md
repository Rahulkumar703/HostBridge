# HostBridge: Technology Selection

_Researched and written 2026-12-02 (Phase C). **Status: PROPOSED. Nothing is installed.** Versions need your approval in Phase E before any `pnpm install`._

## 1. How this was researched

- **Versions and release dates:** read from the npm registry on 2026-12-02. Node.js dates from nodejs.org and the Node release schedule; Electron from the npm registry and its release notes; LiveKit server from its GitHub releases.
- **Vulnerabilities:** every pinned version was queried in the OSV database. **Result: no known advisories for any of the exact versions below.** This only covers advisories OSV knows about today; it is not a guarantee. `pnpm audit` in CI repeats the check (PRIV-04). **Correction from Phase F (2026-12-02):** this OSV check covered only the direct packages. `pnpm audit` on the whole tree found 19 advisories (16 high) in two transitive packages of electron-builder (`tar`, `minimatch`). The high ones are fixed with `overrides` in `pnpm-workspace.yaml` (packaging re-tested); 2 moderate `minimatch` findings remain in build tooling. Also: Electron 45 has no install script (it downloads its binary on first use).
- **Deprecation:** npm's "deprecated" flag is not set on any pinned version.
- **Compatibility:** peer-dependency and Node-engine ranges were read from each package's published metadata (not from memory).
- **Documentation:** official docs via Context7 for LiveKit, Electron, electron-builder, electron-vite, Hono and Playwright; web search for Electron's support policy and for Neon, Vercel and Oracle free-tier limits.
- **Pinning rule used:** exact versions, and the newest release that is **at least about 7 days old**, unless a newer one is needed (see the upgrade policy in `DEPENDENCY_UPGRADE_POLICY.md`). Several `latest` releases are only hours old today, so I did not choose them.

Original requirements and your decisions (D-01 to D-11 in `docs/product/OPEN_QUESTIONS.md`) come first; this document does not change them. `requirement.md` proposed the stack; the table in section 3 says which items were kept and which changed.

## 2. Findings that change the original proposal

| # | Finding | Effect |
|---|---|---|
| 1 | **TypeScript 7.0.2 is the current `latest`, but `typescript-eslint` 8.74.0 only supports TypeScript below 6.1.0.** | Pin **TypeScript 6.0.3** (last 6.x). Revisit TypeScript 7 when typescript-eslint supports it. |
| 2 | **`@vitejs/plugin-react` 6.x requires Vite 8**, and electron-vite 6.0.0, Vitest 5 and `@tailwindcss/vite` 4.3.5 all accept Vite 8. | Pin **Vite 8.3.8** with plugin-react 6.3.0; all peer ranges checked and satisfied. |
| 3 | **Playwright's Electron support is documented as "experimental".** | Keep Playwright for E2E (as in `requirement.md`) but plan manual test fallbacks and keep E2E tests thin. |
| 4 | **Electron Forge 8 and electron-builder 26 are both maintained**, but `requirement.md` wants an NSIS installer and `electron-updater`, which belong to the electron-builder family. | Pin **electron-builder** (not Forge). |
| 5 | **Your installed Node is v24.18.0; the latest 24.x is v24.23.0.** Electron 45 embeds Node 24.x. | Use **Node 24 LTS** and update the patch (needs your approval). |
| 6 | **Self-hosted LiveKit (D-07)** needs a domain, TLS certificate, open UDP and TCP ports, and a separate TURN domain and certificate for restrictive networks. | Listed as external setup for Phase E. |

## 3. Selected technologies

Docs links are the vendor's main documentation sites.

### 3.1 Runtime, package manager and desktop shell

| Technology | Exact version | Released | Docs | Why | Alternatives considered | Compatibility and maintenance |
|---|---|---|---|---|---|---|
| Node.js (dev, CI, API) | **24.23.0** (LTS "Krypton") | 2026-11-30 | [nodejs.org/docs](https://nodejs.org/docs/latest/api/) | Same major as the Node inside Electron 45 (24.23.0 / 24.22.3 in 45.5.0), so tool and runtime behave alike. Supported to 2028-04-30. | Node 26 "Lithium" (Active LTS since 2026-10-28): newer, but Electron 45 does not embed it. Node 22: maintenance, ends 2027-04-30. | All pinned tools accept Node 24 (checked in each package's `engines`). Vercel's supported Node versions were **not verified**; check in Phase F. |
| pnpm | **12.23.0** | 2026-11-22 | [pnpm.io](https://pnpm.io/) | Your decision D-05; strict dependency layout, good workspaces. | npm (not chosen by you). | Requires Node >= 18. **Install method on Windows with Node 24 is not yet verified** (Phase E). |
| Electron | **45.5.0** (Chromium 156.0.8078.109, Node 24.22.3) | 2026-11-24 | [electronjs.org/docs](https://www.electronjs.org/docs/latest/) | Required by the product. 45 is the newest stable major; support policy covers the latest three majors (45, 44, 43), each only on its newest minor. | Tauri / native shells: rejected by `requirement.md` §12 unless budgets fail. | `setContentProtection` uses `WDA_EXCLUDEFROMCAPTURE` on Windows 10 2004+ (matches NFR-10). 45.6.0 was released today; bump after the 7-day rule. |
| electron-vite | **6.0.0** | 2026-10-14 | [electron-vite.org](https://electron-vite.org/) | Maintained build setup for main, preload and renderer with one config. Convention matches `requirement.md` (`src/main`, `src/preload`, `src/renderer`). | Electron Forge Vite template: ties build to Forge. `vite-plugin-electron`: more manual. | Node `^20.19 \|\| >=22.12`; Vite `^6 \|\| ^7 \|\| ^8`. Its guide text says "Vite 5+", but the published peer range is newer; the peer range is what I trusted. |
| electron-builder | **26.18.1** | 2026-10-26 | [electron.build](https://www.electron.build/) | NSIS installer, Start Menu shortcut, GitHub Releases publishing, works with `electron-updater` (all in `requirement.md` §8, F11). | Electron Forge 8.0.1: also maintained, but no built-in NSIS and `electron-updater` is not its path. | 27.0.0 is only alpha; stay on 26. Its `protocols` option is **macOS only** (Phase H), so the Windows link scheme (D-10) is registered at runtime by the app instead. Fuses are configured through its `electronFuses` option (Phase H). |
| electron-updater | **6.8.12** | 2026-10-26 | [electron.build/auto-update](https://www.electron.build/auto-update) | Needed for F11 / FR-22 (timing open, Q-10). Not installed until that decision. | Manual updates. | Same release train as electron-builder. Unsigned updates are a risk (Q-11). |

### 3.2 Renderer, language and styling

| Technology | Exact version | Released | Docs | Why | Alternatives | Compatibility and maintenance |
|---|---|---|---|---|---|---|
| React + React DOM | **19.3.1** | 2026-10-14 | [react.dev](https://react.dev/) | Required by `requirement.md`. | Solid, Svelte: no reason to change. | `react-dom` peer matches. Testing Library 16 supports React 19. |
| TypeScript | **6.0.3** | 2026-04-16 | [typescriptlang.org](https://www.typescriptlang.org/docs/) | Strict mode in CI (§10). | **7.0.2**: newest, but typescript-eslint does not support it yet. | Latest 6.x; maintenance mode likely as 7 matures. Plan the 7 migration (policy). |
| Vite | **8.3.8** | 2026-11-11 | [vite.dev](https://vite.dev/) | Fast dev server and build for the renderer. | Webpack: slower, more config. | Node `^20.19 \|\| >=22.12`. 8.4.1 released today. |
| @vitejs/plugin-react | **6.3.0** | 2026-11-09 | [github.com/vitejs/vite-plugin-react](https://github.com/vitejs/vite-plugin-react) | Official React plugin. | `plugin-react-swc`: not needed. | Peer `vite ^8`. |
| Tailwind CSS + `@tailwindcss/vite` | **4.3.5** | 2026-11-06 | [tailwindcss.com/docs](https://tailwindcss.com/docs) | Small UI; fast to build and consistent; no runtime cost. **Optional**: justified, not essential. | Plain CSS or CSS modules. | `@tailwindcss/vite` supports Vite 5 to 8. |
| @tanstack/react-query | **5.108.2** | 2026-11-20 | [tanstack.com/query](https://tanstack.com/query/latest) | Named in `requirement.md` §5.3 for short-lived API caching. | Plain `fetch` and state. | Peer React 18 or 19. |

### 3.3 Tooling and tests

| Technology | Exact version | Released | Docs | Why | Alternatives | Compatibility and maintenance |
|---|---|---|---|---|---|---|
| Vitest | **5.1.1** | 2026-11-18 | [vitest.dev](https://vitest.dev/) | Unit and component tests (§10). | Jest: heavier with Vite. | Needs Node `^22.12 \|\| ^24 \|\| >=26` and Vite 6.4 to 8. 5.x is a new major (Oct 2026); expect some churn. |
| @testing-library/react | **16.3.3** | 2026-08-27 | [testing-library.com](https://testing-library.com/docs/react-testing-library/intro/) | Component tests. | Enzyme: unmaintained. | Needs `@testing-library/dom` ^10 and a DOM (jsdom or happy-dom), versions chosen in Phase F. |
| Playwright (`@playwright/test`) | **1.65.1** | 2026-11-13 | [playwright.dev](https://playwright.dev/docs/api/class-electron) | E2E for login, join, hide/show, shortcuts (§10). | WebdriverIO / Spectron (dead). | **Electron automation is marked experimental** by Playwright. |
| ESLint | **10.15.0** | 2026-11-13 | [eslint.org](https://eslint.org/docs/latest/) | Lint in CI. | Biome: different ecosystem. | Node `^20.19 \|\| ^22.13 \|\| >=24`. |
| typescript-eslint | **8.74.0** | 2026-11-23 | [typescript-eslint.io](https://typescript-eslint.io/) | TS-aware lint rules. | none | Supports ESLint 10; **TypeScript < 6.1.0 only** (reason for TS 6). |
| Prettier | **3.10.1** | 2026-11-12 | [prettier.io](https://prettier.io/docs/) | Formatting in CI (§10). | Biome. | Stable 3.x. |

### 3.4 Realtime and media

| Technology | Exact version | Released | Docs | Why | Alternatives | Compatibility and maintenance |
|---|---|---|---|---|---|---|
| LiveKit server (self-hosted, D-07) | **v1.13.11** | 2026-10-25 | [docs.livekit.io](https://docs.livekit.io/) | SFU with built-in signaling, simulcast, dynacast, adaptive stream, TURN and token auth. See section 4. | mediasoup 3.32.2 | Open source, active (patch releases every few weeks). Needs domain, TLS, open ports (section 5). |
| livekit-client | **2.25.0** | 2026-11-20 | [docs.livekit.io/reference/client-sdk-js](https://docs.livekit.io/reference/client-sdk-js/) | Browser/Electron SDK: `adaptiveStream`, `dynacast`, screen share, per-track subscribe. | Raw WebRTC: much more code. | Release 2.26.x is 1 to 3 days old. Client and server version compatibility is **assumed from LiveKit's backward-compatible protocol; verify with a real connection in M1**. |
| livekit-server-sdk | **2.20.1** | 2026-11-19 | [docs.livekit.io/reference/server-sdk-js](https://docs.livekit.io/reference/server-sdk-js/) | Issues scoped room tokens (SEC-09); room controls for D-09. | Hand-made JWTs: error-prone. | Node >= 19. |
| @livekit/components-react | **not selected** | n/a | n/a | Prebuilt UI; we need custom behavior (visible-only subscribe, 3 shares). | Revisit if it saves real work. | n/a |

### 3.5 Backend and data

| Technology | Exact version | Released | Docs | Why | Alternatives | Compatibility and maintenance |
|---|---|---|---|---|---|---|
| Hono | **4.13.20** | 2026-11-22 | [hono.dev](https://hono.dev/) | Named in `requirement.md`. Small, TypeScript-first, documented Vercel support (default export of the app). | Fastify, Express: heavier or older style. | 5.0.0 is only a release candidate. |
| @hono/node-server | **2.1.11** | 2026-11-20 | [github.com/honojs/node-server](https://github.com/honojs/node-server) | Run the API locally. Dev only. | none | Peer `hono ^4 \|\| ^5`. |
| Postgres on Neon | managed service | n/a | [neon.com/docs](https://neon.com/docs) | Named in `requirement.md`. Free plan (per Neon's 2026 docs): 100 CU-hours compute, 1 GB storage per project, 5 GB network transfer, scales to zero after 5 minutes. Older pages show smaller numbers; the newer ones are used. | Postgres on the same VM as LiveKit (no extra vendor, more ops); SQLite/Turso. | Cold start after idle adds delay to the first request. |
| pg (node-postgres) + @types/pg | **8.23.1** + **8.23.1** | 2026-09-30, 2026-08-17 | [node-postgres.com](https://node-postgres.com/) | **Changed after D-12 (local Docker):** one driver for the local Docker Postgres and for Neon (Neon accepts normal TCP connections; use its pooled connection string and a small pool). It replaces `@neondatabase/serverless` 1.2.1, which talks to Neon's HTTP/WebSocket proxy and does not work against a plain local Postgres container (Neon Local would need a Neon account). | `@neondatabase/serverless` (HTTP; no dev/prod parity with Docker), postgres.js 4.2.0. | Neon's docs say node-postgres suits long-running Node servers and its serverless driver suits hosts without TCP, so on Vercel functions the number of open connections must be watched (**verify in M2**). If the API later runs on the VM (ADR-0010 option B), `pg` is the right driver anyway. |
| Drizzle ORM + drizzle-kit | **0.45.4** + **0.31.11** | 2026-10-08, 2026-09-21 | [orm.drizzle.team](https://orm.drizzle.team/) | Named in `requirement.md`. Type-safe, parameterized queries (SEC-11). | Prisma, Kysely. | **Still 0.x**; a 1.0 beta exists. Pin exact and read release notes on each bump. Migrations need your approval to run. |
| Zod | **4.6.7** | 2026-10-12 | [zod.dev](https://zod.dev/) | Shared schemas for API and IPC validation (SEC-02, SEC-11). | Valibot. | Used in `packages/shared`. |
| @node-rs/argon2 | **2.2.2** | 2026-10-06 | [github.com/napi-rs/node-rs](https://github.com/napi-rs/node-rs) | Argon2 hashing (SEC-08) with prebuilt binaries. | `argon2` 0.45.2 (native build on install). | **Must be confirmed to run in a Vercel function in Phase F.** |
| jose | **6.2.18** | 2026-11-18 | [github.com/panva/jose](https://github.com/panva/jose) | Sign and verify access JWTs (SEC-08). | `jsonwebtoken`. | Runtime-agnostic. |
| pino | **10.4.0** | 2026-10-02 | [getpino.io](https://getpino.io/) | JSON logs for the API; redact secrets and never log call content. | `console`. | Desktop logging approach: decided in Phase D. |

### 3.6 Local development services in Docker (decision D-12, ADR-0011)

| Service | Image and tag | Checked | Why | Notes |
|---|---|---|---|---|
| Postgres | `postgres:18.6-trixie` | Docker Hub tag list, 2026-12-02 | Neon's default for new projects is Postgres 18 (Neon docs, 2026); Debian-based image keeps sorting behavior close to Neon. 18.7 appeared 2026-11-26 (under the 7-day rule); 19.0 is only days old and Neon opt-in. | Bind to `127.0.0.1` only; password from a git-ignored `.env`; named volume; health check |
| LiveKit server | `livekit/livekit-server:v1.13.11` | Docker Hub tag list, 2026-12-02 | Same version as the production pin | Ports 7880 (signaling), 7881/tcp, one UDP port (7882, mux) for media; TURN off locally; keys from `.env` |
| (later, only if needed) Mail catcher | not chosen | n/a | Only if email verification is added (Q-09) | n/a |

The API and the Electron app run on the host with `pnpm`; only the services run in containers. **Docker status on this PC:** Docker CLI 29.9.3 and Compose v5.7.1 are installed, but the Docker daemon was **not running** when checked (Docker Desktop must be started). WSL2 is present. No image has been pulled.

**Authentication:** custom, built from the above (as in `requirement.md` §7.2), including guest sessions (D-08). Hosted identity providers (Auth0, Clerk) and libraries such as Better Auth or Auth.js were considered and are not recommended here: guests and LiveKit token issuing are custom flows, and the user count is small.

**Monitoring:** deferred (Q-14). `@sentry/electron` 8.5.0 exists and is the likely choice, off by default, with no call content. Not selected yet.

**Not selected (and why):** Electron Forge (section 2 #4), mediasoup (section 4), `@livekit/components-react`, Zustand (React state may be enough; decide when the UI is built), a separate signaling service (LiveKit already provides signaling), microservices (not justified).

## 4. LiveKit vs mediasoup

| Topic | LiveKit (self-hosted) | mediasoup |
|---|---|---|
| What it is | Complete SFU server with signaling, rooms, auth tokens and client SDKs | A library (worker) you build your own server around |
| Work for us | Issue tokens (API), connect the client, room controls | Write signaling, rooms, auth, reconnect logic, client wrapper, subscription logic |
| Simulcast, dynacast, adaptive stream | Built in and exposed by `livekit-client` (checked in the docs: `adaptiveStream`, `dynacast`) | Possible, but you implement the policy |
| Multiple simultaneous screen shares | Each share is a separate published track; viewers subscribe to the ones they pick | Same idea, but all control code is yours |
| TURN and restricted networks | Embedded TURN/STUN with TLS on 443 (needs own domain and certificate) | You run coturn or similar yourself |
| Hosting needs | One server binary, ports 7880 (behind TLS proxy), 7881/TCP, UDP range or one UDP port, optional TURN | Node >= 22 server with native C++ worker build, plus all of the above built by you |
| Operations | Moderate (VM, updates, monitoring) | Higher (more of your own code to run and secure) |
| Cost | Free software; you pay for the VM and bandwidth | Free software; same hosting cost plus more development time |
| Maturity | Active, frequent releases | Active, mature, low level |
| Best for | Small team that wants working calls quickly | Teams needing full control of media routing |

**Recommendation:** LiveKit. For a small team and a beginner-friendly build, the extra control from mediasoup does not pay for the code you would have to write and secure. This still depends on the M1 prototype (connection, 3 shares, budgets), which can disprove it.

## 5. Self-hosting reality check (D-07)

What the official LiveKit docs require (read on 2026-12-02):

- A **domain** and a **TLS certificate from a trusted CA** for the signaling endpoint (for example `wss://livekit.example.com`); self-signed certificates do not work.
- **Open ports:** 443/TCP (signaling, via a TLS proxy), 7881/TCP (media fallback), 50000-60000/UDP or a single UDP port, optionally 3478/UDP (TURN/STUN).
- **TURN/TLS** for users behind strict firewalls needs a **separate TURN domain and certificate**; without a load balancer its TLS port must be 443.

**Free VM option:** Oracle Cloud's Always Free tier lists Ampere A1 compute (up to 4 cores and 24 GB in total) and 10 TB per month outbound traffic. Its sign-up, capacity availability and account-reclaim rules were **not verified**; treat it as a candidate, not a plan. A small paid VM from any provider is the fallback.

**Bandwidth (my rough estimate, not measured):**

| Case | Assumption | Server outbound | Per hour |
|---|---|---|---|
| Typical | 8 people; each sees 7 small camera tiles (about 0.3 Mbps) plus 1 share (1.5 Mbps) | about 29 Mbps | about 13 GB |
| Worst | 8 people; each sees 7 cameras (1 Mbps) and all 3 shares (1.5 Mbps) | about 92 Mbps | about 41 GB |

10 TB per month is therefore roughly 770 hours at the typical rate and 240 hours at the worst. Real numbers come from the M4 measurements.

**API hosting:** your decision D-07 makes a VM available anyway. Keeping the API on Vercel Hobby is allowed by `requirement.md`, but Vercel states Hobby is for non-commercial use only (checked in its fair-use docs), and Hobby function duration is 300 s in current docs (older pages say 10-60 s). Running the API on the same VM is an option for Phase D to weigh.

## 6. Risks

1. **Playwright for Electron is experimental** (E2E can break on upgrades).
2. **Vitest 5, Vite 8, ESLint 10, TypeScript 7 availability** are all new majors; expect some tooling churn. Exact pins and a lockfile contain it.
3. **Drizzle is pre-1.0**; bumps can break.
4. **Self-hosting effort** is real for a beginner: domain, TLS renewal, firewall, TURN, updates.
5. **Free-tier limits and rules change** (Neon figures differ between pages; Vercel duration figures differ between pages). Re-check before launch.
6. **Argon2 native binary on Vercel** unverified.
7. **Client-server version match** (livekit-client 2.25.0 with server 1.13.11) unverified.
8. **Electron 46** appears in pull-request references (not yet stable as far as I could see, unverified).

## 7. Still to verify (in Phase E/F, before or while installing)

- Vercel's supported Node versions; where the API ends up running.
- Install method and version behavior of pnpm 12 on Windows with Node 24.
- `hostbridge://` (D-10) runtime registration with a real installed build, and its cleanup on uninstall; NSIS Start Menu behavior.
- `@node-rs/argon2` inside a Vercel function.
- A real LiveKit connection with the pinned client and server versions.
- jsdom or happy-dom and `@testing-library/dom` versions.
- Docker Desktop on Windows: start the daemon; UDP port publishing for LiveKit's single media port from the host app (`127.0.0.1:7882`); `ws://localhost` signaling from the secure app origin; LiveKit reaching the API webhook at `host.docker.internal`.
- Docker Desktop license terms for your use (not researched).
- Connection counts with `pg` from Vercel functions (ADR-0010 option A).

## Addendum 2026-12-21: syntax highlighting for AI answer code blocks

- **Decision (approved by the user for this task):** `prismjs` 1.30.0 (exact pin), license MIT, plus `@types/prismjs` 1.26.6 (dev, types only). Used in `apps/desktop` renderer only.
- **Since 2026-12-25 (ADR-0034):** AI answers are removed; prismjs still shows the code in answers already saved or sent in chats.
- **Why:** fenced code in AI answers needs editor-style highlighting. `Prism.tokenize` returns data, which React renders as spans (no HTML string, no `dangerouslySetInnerHTML`). Token colours come from CSS classes in `index.css` (no inline styles), so the CSP is unchanged. No network at runtime.
- **Alternatives:** `prism-react-renderer` 2.4.1 (MIT) bundles a Prism without Java, SQL or bash, so it would need `prismjs` anyway plus a global-Prism workaround; rejected as an extra dependency. `highlight.js` and `shiki` not chosen (shiki is heavier and loads WASM/grammars).
- **Loading:** dynamic import (`components/code/prism.ts`), only the grammars for java, js, jsx, ts, tsx, sql, json, bash, python, markup (html/xml), css, yaml. Plain monospace block shows until it loads; unknown languages stay plain.
- **Size (`pnpm --filter @hostbridge/desktop build`):** main chunk `index-*.js` 955.58 kB before, 957.83 kB after (+2.25 kB, the code block component). Lazy chunks about 37 kB total (core 7.45, bash 6.14, javascript 4.64, sql 3.26, markup 2.84, java 2.76, jsx 2.41, python 2.11, yaml 1.97, typescript 1.29, css 1.23, clike 0.70, json 0.44, tsx 0.30, loader 1.46), fetched only when an answer has a known-language code block.
- **Audit:** `pnpm audit --prod` reports 3 moderate advisories, none for prismjs.
- **Source:** Context7 `/prismjs/prism` and `/formidablelabs/prism-react-renderer`, 2026-12-21; versions from `npm view`.
