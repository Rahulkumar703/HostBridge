# Git workflow

- Branches: `main` is stable. Work on `feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `chore/<topic>`.
- Commits follow Conventional Commits: `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`. One logical change per commit.
- Commit only when the user asks. Never push, force-push, amend, rebase or publish without explicit approval.
- Never commit secrets, `.env*`, build output, `node_modules` or test artifacts (see `.gitignore`). Check `git status` before committing.
- Never discard files or changes you did not create.
