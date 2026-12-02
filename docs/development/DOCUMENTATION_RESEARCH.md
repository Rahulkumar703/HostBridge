# Documentation research guidelines

_Written 2026-12-02 (Phase G). Used by the `documentation-research` skill and by every agent before choosing or using a library, API or version._

## 1. Order of sources

1. **Context7** (connected through `.mcp.json`, hosted endpoint, no key): official library documentation, version-aware. Ask for the installed version.
2. **Package registry** (npm): the real latest version, release date, `engines`, peer ranges, deprecation flag.
3. **Official vendor documentation and release notes** (for example electronjs.org, docs.livekit.io, pnpm.io): when Context7 lacks the answer or the topic is time-sensitive (pricing, free-tier limits, support policy).
4. **Security databases:** OSV (`api.osv.dev`) for a specific version, and `pnpm audit` for the whole dependency tree.
5. Blogs and forums only as hints, never as the source of a version, a limit or an API signature.

Never rely on memory for versions, API signatures, limits or prices. If something cannot be verified, say "unverified" and list it in the document you are writing.

## 2. How to use Context7 efficiently

- `resolve-library-id` once per library, then `query-docs` with one specific question per call, no more than three calls per library per question.
- Put what you need in the question ("how does `setDisplayMediaRequestHandler` choose a source on Windows", not "screen sharing").
- Pass `version` when a project version is known.
- Do not include secrets, personal data or proprietary code in queries; they are sent to an external service.
- If two sources disagree, prefer the newer official page, state the conflict, and record both.

## 3. What to record

Whatever you learn that the project depends on goes into the docs, so it is not researched twice:

- Technology and version choices: `docs/architecture/TECHNOLOGY_SELECTION.md` (version, release date, reason, alternatives, risks).
- Decisions: an ADR in `docs/architecture/decisions/`.
- Unverified points: the "verify later" sections of the architecture documents.
- Every external fact carries its source URL and the date checked.

## 4. Checklist before using a dependency or API

1. Current stable version and release date; maintenance status.
2. Compatible with Node 24, Electron 45, TypeScript 6 and the other pinned packages (check `engines` and peers).
3. Breaking changes and deprecations since the version you remember.
4. Known advisories for the exact version (OSV) and for its dependency tree (`pnpm audit`).
5. Is it experimental? If yes, an ADR is needed.
6. Does the project already have a package that does the job? Prefer that.

## 5. Status of the integration

Context7 is configured in `.mcp.json` and its two tools are pre-approved in `.claude/settings.json`. It was used throughout Phases C to F. Re-verify in Phase H by looking up one library.
