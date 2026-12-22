# Release rules

When the user asks for a release (preprod or prod):

1. **Merge to `main` first.** Bump the version, commit, merge the feature branch into `main` (`--no-ff`, like earlier releases) and push `main` **before** building or publishing anything.
2. **The tag must point at the latest `main` commit.** `scripts/release.mjs` makes the GitHub release with `gh release create`, which puts a new tag on the default branch head. So release from an up-to-date, pushed `main` and the tag lands on the right commit with no force-push. Never create the release while `main` is behind.
3. After publishing, check `gh release view v<version> --json targetCommitish` and `git ls-remote --tags origin v<version>`: the tag must equal `git rev-parse origin/main`. If it does not, tell the user; moving a tag needs a force-push, which the safety hook blocks (the user runs it).
4. Order: checks and tests pass -> version bump -> commit -> merge to main -> push main -> `pack:win:<mode>` -> `release.mjs` -> verify tag -> update `docs/PROJECT_STATUS.md`.
5. Pushing `main` and publishing a release need the user's explicit request (a release request counts). Never commit `.claude/settings.json`.
