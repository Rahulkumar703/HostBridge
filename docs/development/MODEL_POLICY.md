# Model allocation and token efficiency

_Written 2026-12-02 (Phase G). Describes what is configured today and its limits. Status of verification is stated in each section._

## 1. Allocation policy

| Model alias | Use it for | Never use it for |
|---|---|---|
| **opus** | Major architecture and ADRs, hard WebRTC problems, critical security analysis, independent reviews before a release | Routine edits, formatting, simple searches |
| **sonnet** | The main session (orchestrator), normal implementation (frontend, Electron, backend, realtime integration), tests, refactoring | Final judgment on a critical security or architecture question |
| **haiku** | Simple file exploration, lightweight lookups, routine documentation, small isolated tasks | Anything security-relevant, any design decision, anything that changes code in several places |

Rules: an expensive model is not the default for everything, and a weaker model never decides a critical question. When unsure whether a task is critical, treat it as critical and use opus for the review step.

## 2. How it is configured (and what is automatic)

| Piece | Where | Model |
|---|---|---|
| Main session | Chosen by the user with `/model` | Sonnet recommended |
| `architect` agent | `.claude/agents/architect.md` (`model: opus`) | opus, read-only |
| `security-auditor` agent | `.claude/agents/security-auditor.md` (`model: opus`) | opus, read-only |
| `electron-engineer`, `frontend-engineer`, `realtime-engineer`, `qa-performance-engineer` | their agent files (`model: sonnet`) | sonnet |
| Skills `security-audit`, `test-feature`, `performance-audit` | `.claude/skills/*/SKILL.md` (`context: fork`, `agent: ...`) | model of the agent they run |
| Haiku work | No dedicated agent. When the main session spawns a general helper for a simple task it sets `model: haiku` for that call | haiku |

**Models are written as aliases (`opus`, `sonnet`, `haiku`), never as version IDs**, so they do not go stale. To change one, edit the single `model:` line in the agent file.

### Limits of automatic routing

- **There is no automatic, per-task model routing.** Each agent has a fixed model; the main session (or you) decides which agent to call and when to use opus. Nothing here chooses a model by itself based on difficulty.
- A skill that runs in an agent uses that agent's model; skills that run in the main session use the main session's model.
- Aliases map to the current model of each family in the Claude Code version you run; they can move when new models are released. Phase H checks that the aliases resolve by calling each agent once. That check had not been run when this was written.

## 3. Token-saving practices

- **Look narrowly:** use Grep and Glob, read line ranges, never read whole large files or lockfiles. The `Explore`-style helper on haiku is for wide searches; ask it for a conclusion, not file dumps.
- **Few agents:** at most two or three in parallel for routine work; never two on the same files; no agent for a task that takes a handful of tool calls.
- **Short reports:** agents return results, file paths with line numbers and decisions, not copied code or logs.
- **One load, many uses:** `CLAUDE.md` is short; detailed rules are path-scoped (`.claude/rules/`) and load only when matching files are touched; skills point to docs instead of repeating them.
- **Docs lookups:** Context7 first, one question per call, at most three calls per library; record the answer in the docs instead of looking it up again.
- **Context hygiene:** `/context` to see usage; `/compact` at the end of a task or phase (the PreCompact hook tells the summary what to keep); `/clear` between unrelated tasks. `docs/PROJECT_STATUS.md` is the short, current source of truth after either.
- **Cheap checks first:** one test file before the whole suite; E2E and audits only when needed (see the tiers in `.claude/skills/implement-feature/SKILL.md`).

## 4. Agent matrix

| Agent | Model | Tools | May edit |
|---|---|---|---|
| architect | opus | Read, Grep, Glob, Context7 | nothing (read-only) |
| security-auditor | opus | Read, Grep, Glob, Context7 | nothing (read-only) |
| electron-engineer | sonnet | + Edit, Write, Bash | `apps/desktop/src/main`, `src/preload`, IPC contracts in `packages/shared` |
| frontend-engineer | sonnet | + Edit, Write, Bash | `apps/desktop/src/renderer` |
| realtime-engineer | sonnet | + Edit, Write, Bash | realtime and media code, LiveKit token routes with the main session |
| qa-performance-engineer | sonnet | + Edit, Write, Bash | test files, test config, `docs/testing`, `docs/performance` |

"May edit" is an instruction in each agent's prompt, not a technical barrier. The main session is the orchestrator and assigns non-overlapping areas. Experimental Agent Teams are not enabled.
