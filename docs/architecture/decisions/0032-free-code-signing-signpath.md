# ADR-0032: Free code signing for the desktop installer (SignPath Foundation)

Status: **accepted** (decision: you approved it and the MIT license on 2026-12-24). Built in the repository the same day; the SignPath side is not set up yet (see "Set up" below). Answers Q-11 (signing, open in ADR-0017). Milestone M5.

## Context
The Windows installer is unsigned, so Windows SmartScreen warns on every download, and
electron-updater cannot check who published an update (ADR-0017: anyone who controls the GitHub
release can ship code to every tester). You want a **free** option.

Facts checked on 2026-12-24 (sources at the end):
- SmartScreen no longer gives any certificate (EV or OV) instant trust. A signed file still warns
  until it builds download reputation, so signing does not make the warning go away on day one.
  With under 100 users the reputation builds slowly.
- Azure Artifact Signing is paid, and individuals can only use it in the USA and Canada.
- The Microsoft Store signs MSIX packages for free, but updates would then come from the Store.
- **SignPath Foundation** signs open-source projects for free.

## Decision
Sign the desktop installer for free through SignPath Foundation:

1. **License the repository as open source (MIT).** SignPath requires an OSI-approved license for
   every component and no closed-source parts. The repository is already public but has no license.
   The bundled packages are MIT or Apache-2.0 (checked 2026-12-24: electron, electron-updater,
   prismjs, react, react-dom, tailwindcss: MIT; sherpa-onnx-node and sherpa-onnx-win-x64:
   Apache-2.0; livekit-client: Apache-2.0). Speech models are downloaded at run time, not bundled.
2. **Build releases in GitHub Actions**, not on this PC. SignPath only signs artifacts that a
   GitHub workflow produced (origin verification: repository, branch, commit, job), and open-source
   projects must use GitHub-hosted runners.
3. **Two signing requests per release** (`signpath/github-action-submit-signing-request@v3`; the
   artifact is first uploaded with `actions/upload-artifact`):
   - a. a full installer build (`electron-builder --win nsis`); only its unpacked app is used, and
     `HostBridge.exe` in it is signed. A `--dir` build is not enough: electron-builder writes
     `resources/app-update.yml` only in an installer build, and `--prepackaged` does not write it
     either (checked 2026-12-24), so the app would never update;
   - b. build the NSIS installer from the signed app (`--prepackaged`), sign the installer.
   SignPath documents deep signing only for MSI, not NSIS, so the uninstaller inside the installer
   stays unsigned (SmartScreen checks the downloaded installer, not the uninstaller).
   Upstream DLLs (Electron, sherpa-onnx) stay unsigned; SignPath restricts signing upstream code.
4. **Fix the update files after signing.** Signing changes the installer's bytes, so the SHA-512 and
   size in `preprod.yml` / `latest.yml` and the `.blockmap` are written again from the signed file
   (small script in `apps/desktop/scripts/`). Otherwise auto-update rejects the download.
5. **Turn on update signature checks.** Set the publisher name to the certificate's subject
   (SignPath Foundation) so electron-updater accepts only updates signed by it. An app built
   before this (1.7.2) has no publisher name and still accepts the first signed update.
6. **Publish** the signed installer, blockmap and channel file as the GitHub release from the
   workflow (a tag `v<version>` on `main`, same rule as `.claude/rules/release.md`), after a
   SignPath approver approves the signing request.
7. **Required project pages:** a "Code signing policy" section in `README.md` and in each release
   text, with the wording SignPath asks for, the team roles (authors, reviewers, approvers: you)
   and a privacy statement. The privacy statement says which data leaves the PC and when: the API
   and LiveKit server you choose; AssemblyAI only when you add a key and choose cloud
   subtitles; ChatGPT only when you switch it on. (Gemini and Groq were removed, ADR-0034.)

**Who does what.** You: pick the license (MIT recommended), create the SignPath account and apply
(Claude does not create accounts), turn on two-factor login on GitHub and SignPath, approve each
release in SignPath, add the GitHub secret `SIGNPATH_API_TOKEN` and the variables for the
organization id and the preprod address. Claude: the license file, README sections, the release
workflow, the two artifact configurations (XML, kept in the repo), the update-file script,
electron-builder settings, tests for the script, and updates to ADR-0017, `release.md`,
`docs/development/` and the status file.

## As built (2026-12-24)
- `LICENSE` (MIT) and `"license": "MIT"` in every `package.json`. Git history scanned first for
  committed secrets (key patterns, private keys, `.env` files): none found, only generator code and
  `replace-...` placeholders in example files.
- `.github/workflows/desktop-release.yml`: started by hand on `main` (preprod or prod). Checks,
  stage a, SignPath (app), stage b, SignPath (installer), signature checks
  (`Get-AuthenticodeSignature`, subject `CN=SignPath Foundation`), update files, release, tag check.
  Server addresses come from repository variables (`PREPROD_API_URL` and so on; electron-vite takes
  `MAIN_VITE_*` from the environment, checked). `release.mjs --signed` adds the SignPath wording to
  the release text, and `RELEASE_TARGET` tags the commit that was built.
- `.signpath/artifact-configurations/hostbridge-app.xml` and `hostbridge-installer.xml`, to paste
  into SignPath.
- `apps/desktop/scripts/update-files.mjs`: rewrites the channel file and rebuilds the `.blockmap`
  with electron-builder's own code (`app-builder-lib`, pinned 26.18.1). On the unsigned 1.7.2
  installer it produced a byte-identical blockmap and the same SHA-512 and size as `preprod.yml`.
- `apps/desktop/scripts/check-installer.mjs`: reads `app-update.yml` from inside the installer and
  fails the release unless it has the channel and `publisherName: SignPath Foundation` (passes on a
  test build made the new way; fails on the published 1.7.2 installer, as it should).
- Publisher name: `--config.win.signtoolOptions.publisherName=SignPath Foundation` (the
  electron-builder 26 option), set only in the workflow, so a local unsigned build never claims it.
- README: "Code signing policy", "Privacy" and "License" sections.

## Set up (you, once)
1. Create a SignPath account and apply for the free open-source subscription (https://signpath.org/apply);
   turn on two-factor login on GitHub and SignPath.
2. In SignPath: project `hostbridge` linked to this repository with the GitHub trusted build system;
   artifact configurations `hostbridge-app` and `hostbridge-installer` (paste the two XML files);
   signing policy `release-signing` (branch `main`, origin verification on, you as approver).
3. In GitHub repository settings: secret `SIGNPATH_API_TOKEN`; variables `SIGNPATH_ORGANIZATION_ID`,
   `PREPROD_API_URL` (`http://100.121.82.97:8787`), `PREPROD_LIVEKIT_URL` (`ws://100.121.82.97:7880`),
   and later `PROD_API_URL` / `PROD_LIVEKIT_URL`.
4. Bump the version (the next after 1.9.0; 1.8.0, 1.8.1 and 1.9.0 were released unsigned before this set up), push `main`, run the workflow, approve the two signing requests.

## Alternatives considered
- **Stay unsigned:** free and nothing to build, but the update risk in ADR-0017 stays.
- **OV certificate from a certificate authority:** your own name as publisher, no open-source
  requirement; paid every year (price not checked).
- **Azure Artifact Signing:** paid; individuals only in the USA and Canada.
- **Microsoft Store (MSIX, signed by the Store for free):** no GitHub auto-update, Store review.
- **Self-signed certificate:** free, but SmartScreen and electron-updater do not trust it.

## Consequences
- Good: a trusted signature on the installer for free; updates must be signed (closes the
  ADR-0017 risk); releases are built from the repository, the same way every time.
- Bad: the publisher shown is "SignPath Foundation", not you. The code becomes open source under
  MIT (anyone may reuse it). Each release waits for a manual approval in SignPath. Releases no longer
  come from `pnpm release:preprod` on this PC. The preprod address is built in from a GitHub
  variable.
- Risks:
  - **SignPath may refuse the project.** They are not obliged to accept, and they reject unwanted
    software and tools that get around security measures. HostBridge hides its own window from
    screen capture (`setContentProtection`) and has low-profile window features (ADR-0006,
    ADR-0012). The README must describe these openly.
  - SmartScreen can still warn until downloads build reputation.
  - A signing request that waits longer than the action's timeout (600 s by default) fails the
    job; the workflow must allow for approval time.

## Verify later (on the first signed release)
- Whether SignPath can sign files inside an NSIS installer (then the uninstaller could be signed too).
- That the signing certificate's common name is exactly `SignPath Foundation` (the workflow checks
  the subject; electron-updater compares it with `publisherName`).
- A real update: 1.7.2 (unsigned) to 1.7.3 (signed), then 1.7.3 to the next signed version.
- That the workflow runs as written (not run yet: it needs the SignPath setup).
- How long SignPath approval takes for a new project (their apply page did not load).

## Sources (read 2026-12-24)
- SignPath Foundation terms: https://signpath.org/terms
- SignPath GitHub integration: https://docs.signpath.io/trusted-build-systems/github ;
  origin verification: https://docs.signpath.io/origin-verification ;
  artifact configurations: https://docs.signpath.io/artifact-configuration
- electron-builder Windows code signing (custom hook, publisher name):
  https://www.electron.build/docs/features/code-signing/code-signing-win/
- SmartScreen reputation: https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation ;
  code signing options: https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options
- Azure Artifact Signing pricing: https://azure.microsoft.com/en-us/pricing/details/artifact-signing/
