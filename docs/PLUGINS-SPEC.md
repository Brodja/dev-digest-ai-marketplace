# Plugins spec — version 1.0.0, and what 1.1.0 adds

What each plugin contains, what we change while extracting it, and what the live probes showed. Written before any plugin code; accepted 2026-12-21. The components come from the DevDigest repository; its name and paths must not appear under `plugins/`. Install order and calls between plugins: [DEPENDENCY-GRAPH.md](DEPENDENCY-GRAPH.md).

- **Product packages** below means DevDigest's own folders: `server`, `client`, `reviewer-core`, `mcp-server`, `agent-runner`, `e2e`.
- **Order of work for 1.0.0:** transfer without optimisation → the commit used as the cost baseline → one optimisation from §9 → quality gate → tag 1.0.0. The transfer removes product details and fixes broken links, but does not shorten prompts.
- **1.1.0 adds one rule and nothing else:** `spec-creator` does not finish a spec while a mandatory requirement has no acceptance criterion. The rule, and what stays
  as it was: [§15](#15-sdd-engineering-110). §1–§14 describe 1.0.0 and hold for 1.1.0 too.

## 1. Plugins

| Plugin | Purpose | Owner | Contents | Depends on | Why it ships as one unit |
|--------|---------|-------|----------|------------|--------------------------|
| `engineering-standards` | One source of engineering rules for people and agents | @Brodja, standards | 10 skills (§2) | — | Rules change together with the stack, not with the workflow |
| `research-tools` | Answer one question about the repository or the web, with evidence | @Brodja, workflow | agent `researcher` | — | Useful alone; read-only |
| `architecture-review` | Read-only review of a change set against layer rules | @Brodja, standards | agent `architecture-reviewer`, evals | `engineering-standards` ^1.0.0 | The reviewer, its severity scale and its evals change together |
| `sdd-engineering` | Spec → plan → code → tests → review → retro | @Brodja, workflow | 5 agents, 3 skills, guard hook, shared scripts, evals | the three above, ^1.0.0 | The plan format is shared by the planner, the parser scripts and the agents |

`CODEOWNERS` has one line per plugin folder. `version` lives in `plugin.json` only. **Examples:** install one with `claude plugin install <name>@dev-digest-ai-marketplace --scope project`, then:
- `engineering-standards`: "Design the orders table" → Claude loads `engineering-standards:postgresql-table-design`.
- `research-tools`: `@agent-research-tools:researcher Which modules read the webhook secret, and what do the provider docs say about rotating it?`
- `architecture-review`: "Run `architecture-review:architecture-reviewer` on this change set", followed by the output of `git diff -U0 HEAD`.
- `sdd-engineering`: `claude --agent sdd-engineering:spec-creator` → you approve the spec → `claude --agent sdd-engineering:implementation-planner` → you approve the plan → `/sdd-engineering:run-plan docs/plans/001-csv-export.md` → `/sdd-engineering:workflow-retro`.

## 2. Inventory

Groups: **R** reusable · **P** project-specific · **O** optional integration · **L** local leftover.

| Component | Group | Goes to | Used by, or why it does not ship |
|-----------|-------|---------|-----------------------------------|
| **Agents:** `researcher` | R | research-tools | spec-creator, planner; useful alone |
| `architecture-reviewer` | R | architecture-review | `run-plan`; useful alone |
| `spec-creator` | R (its MCP tools: O) | sdd-engineering | First step; the MCP tools are dropped |
| `implementation-planner` | R | sdd-engineering | Second step |
| `implementer`, `test-writer`, `plan-verifier` | R | sdd-engineering | `run-plan` calls all three, so none can be left out |
| `doc-writer` | P | — | Not called by `run-plan`; tied to the product's docs folders |
| **Skills:** `onion-architecture` | R after a rewrite | engineering-standards | architecture-reviewer, spec-creator, planner, implementer, test-writer |
| `frontend-architecture` | R after a rewrite | engineering-standards | architecture-reviewer, planner, implementer |
| `fastify-best-practices` | R | engineering-standards | planner, test-writer; implementer on demand |
| `drizzle-orm-patterns`, `postgresql-table-design`, `zod`, `react-best-practices` | R | engineering-standards | planner; implementer on demand |
| `security`, `mermaid-diagram` | R | engineering-standards | planner, spec-creator |
| `react-testing-library` | R | engineering-standards | test-writer, for UI tests |
| `next-best-practices` | R | — | It has no licence (§10); planner and implementer lose the reference |
| `typescript-expert` | R | — | No agent refers to it |
| `unit-testing` | P | — | No agent refers to it; tied to product doubles. Candidate for a later version |
| `run-plan`, `workflow-retro` | R after a rewrite | sdd-engineering | The orchestrator; the retro is run by hand after it |
| `engineering-insights` | R after a rewrite | sdd-engineering | test-writer (preloaded), implementer, `run-plan` |
| `pr-self-review` | P | — (5 of its files move, §5) | A review checklist for one product |
| `unit-testing-workspace` | L | — | Local eval output |
| **Hook:** `agent-guard.mjs` | R after a rewrite | sdd-engineering | Keeps writing agents inside their paths (§7) |
| **Evals:** `agents/architecture-reviewer` | R after a rewrite | architecture-review | Same checks on neutral diffs, native eval format |
| `agents/test-writer` | R after a rewrite | Not moved yet | Not among the evals of 1.0.0; the guard and format tests in `tests/` cover the agent without a model |
| `workflow`: activation pair, dispatch case | R after a rewrite | sdd-engineering | Positive and negative triggers |
| `workflow`: three routing traces | P | — | Check the product's own instruction files |
| `skills/unit-testing`, and `evals/` inside that skill | P | — | The skill is not shipped |
| Harness: `src`, `scripts`, `docs`, `README.md`, configs | P | — | Replaced by `claude plugin eval` |
| `proxy/` | O | — | Model proxy that needs an API key |
| `results/`; also `settings.local.json` | L | — | Run output; personal settings |
| New: "spec and plan for a small feature" | — | sdd-engineering | The fixed scenario for quality and cost |
| **Support:** `*.test.mjs` and fixtures of the scripts | R | repository `tests/`, not `plugins/` | Run in CI; users do not need them, and fixtures contain sample paths |
| `specs/TEMPLATE.md` (outside `.claude`) | R | sdd-engineering | Becomes part of the `spec-creator` prompt (§4) |
| `skills-lock.json`; READMEs of `agents/` and `skills/` | P | — | Input for §10 and for plugin READMEs. The lock file also lists two skills that are not in the folder |

## 3. What changes in each component

| Component | Remove or generalise |
|-----------|----------------------|
| **All** | Product name; the product's secrets file path (→ "`.env*` and files that look like credentials"); the note about `cd` and a version manager; `hooks:` in agent frontmatter; `.claude/...` paths; bare agent names (→ scoped); mentions of `doc-writer`, `pr-self-review` and a security reviewer that does not exist; rules for old plan and spec formats |
| `researcher` | Package map and "look here first" table, cloned-repositories folder, sample paths in the report template → "read the repository's instructions first, then map it" |
| `architecture-reviewer` | Checks on the shared contracts folder, error class, prompt assembly, UI kit and data hooks → "rules in the repository's architecture docs", then the generic checks: ring direction, contract placement, vendor types crossing a port, coupling. Input is our scope output **or** a plain `git diff -U0` |
| `severity.md` | Moves into the `architecture-reviewer` prompt (§4). Drop the list of known failing tests, contract file path, product-only CRITICAL items and a verdict string that is not in English. Keep the scale, NEW/OLD, a generic closed catalog, the skeptic questions, and the mapping for the sources this agent has: gate, repository documents, its two skills. The rows for other skills served `pr-self-review`, which is not shipped |
| `spec-creator` | 4 MCP tools and `ToolSearch`; the package → folder table; test levels tied to product helpers. The spec template becomes part of the prompt |
| `implementation-planner` | Command table per package, contracts-folder and migration commands, stack start scripts, dependency-gate command → "commands found in the project (§8)"; the routing table becomes part of the prompt |
| `implementer` | Package names and package managers, do-not-touch list, gate condition → read from the project's instructions; "read SKILL.md by path" → Skill tool (§4) |
| `test-writer` | Six test path patterns, helper and mock paths, "project overrides of the skills", command table → test locations found from neighbouring tests |
| `plan-verifier` | Sample paths and commands only |
| `run-plan` scripts | `plan.mjs`: package list, sides, test paths, insights path, migrations folder, suite and stack patterns. `checks.mjs`: package table, one runner, "package A also checks B". `io.mjs`: repository root taken from the script's own location. Test-writer sides → one per workspace package the plan touches, at most two in parallel |
| `scope.mjs`, `depcruise-changed.mjs`, `lib.mjs` | Surfaces, package names, command list, hard flags for product paths, list of course skills, base branch `main` only |
| `routing.md` | Moves into the `implementation-planner` prompt. Folder → skill rules become dependency → skill rules: `fastify` in the package manifest → the Fastify skill, and so on |
| `workflow-retro` | Package names in log file patterns; root from the script's location; ledger link. Accept scoped agent names. `prices.json` keeps its date and is described as an estimate |
| `engineering-insights` | Six package names in the description, table and shell script; product examples. Any folder with an `INSIGHTS.md` counts as a log |
| `onion-architecture` | Ring table, layer map, baseline and drift list are product facts → generic rings with "map them to your folders". The gate config becomes an example the user copies |
| `frontend-architecture` | Every "precedent" column, folder map, drift list, largest-files list → generic placement table and rules |
| External skills | Text stays as is, except: `drizzle-orm-patterns` loses `allowed-tools` (it pre-approves shell and writes); a link to a missing file in `mermaid-diagram` and in `zod`; a command in `security` that downloads a third-party skill |
| Evals | Product files in diffs, prompts that are not in English, the custom runner |

## 4. Cross-plugin rules: documentation and probes

| Question | Answer | Basis |
|----------|--------|-------|
| Does `skills:` of an agent accept a skill of another plugin (`engineering-standards:zod`)? | Yes, when the agent runs as a subagent. When it runs as the session (`--agent`), nothing is preloaded. A missing skill gives only a debug-log warning | [Documented](https://code.claude.com/docs/en/sub-agents#preload-skills-into-subagents) in general; P1, P2 |
| How does an agent read such a skill on demand? | With the Skill tool and the scoped name, in both modes, without a permission prompt. A reference file of it in the plugin cache needs a permission, or the rule `Read(~/.claude/plugins/cache/<marketplace>/**)` | P2, P4 |
| What is `agent_type` in a hook for a plugin agent? | Always the scoped name, `sdd-engineering:implementer`: as a subagent, with `--agent`, and even when started by the bare name. `agent_id` is present only for subagents | [Documented](https://code.claude.com/docs/en/hooks#subagentstart); P3 |
| Can a component read files of another plugin? | Not by a relative path: [plugin folders are copied one by one](https://code.claude.com/docs/en/plugins/loading#in-place-and-copied-plugins). Even an agent's own `${CLAUDE_PLUGIN_ROOT}` file and the reference files of a loaded skill are outside the project, so `Read` asks for permission, and is refused when nobody can answer | Documented; P4 |

**What follows for the agents:**
- `spec-creator`, `implementation-planner`, `implementer` and `test-writer` get the `Skill` tool. The guard hook allows them only `engineering-standards:*` and `sdd-engineering:engineering-insights`. Copies, symlinks and cache paths were rejected: a second copy, or a path with a version.
- `skills:` stays in the frontmatter of every agent that needs the same skills each time. `spec-creator`, which usually runs with `--agent`, starts with the step "load the listed skills with the Skill tool unless their text is already in your context".
- `implementation-planner` has no `skills:` since the optimisation of §9: after `package.json` it loads with the Skill tool only the skills whose row in its routing table fits the project and the change, the same way in both modes.
- Text that one agent always needs goes into its prompt instead of a separate file: the severity scale, the spec template, the routing table.
- Reference files of skills: `run-plan` preflight finds the plugin folders with `claude plugin list --json` (`installPath`) and copies the files of the skills that the tasks name, and of those that implementer and test-writer preload, into `.run-plan/<NNN>/refs/`; with `--plugin-dir`, or without the `claude` command, this step is skipped with a message. Outside `run-plan` the agent works from `SKILL.md`, and the user may approve a read. READMEs show an optional allow rule.
- `architecture-reviewer`, `plan-verifier` and `researcher` stay without `Skill`; the reviewer always runs as a subagent, where preloading works.

## 5. Hidden links

Files a component reads or runs outside its own folder.

| # | Who | Outside file | Resolution |
|---|-----|--------------|------------|
| 1 | `run-plan`, implementer, architecture-reviewer, plan-verifier | `pr-self-review/scripts/`: `scope.mjs`, `depcruise-changed.mjs` and `lib.mjs`, which both import but no agent names | Move all three to sdd-engineering `scripts/`. Reviewers only receive their output |
| 2 | architecture-reviewer; implementer, test-writer, `run-plan` | `pr-self-review/severity.md` | Into the `architecture-reviewer` prompt. The other three used only the list of known failures: the run's baseline replaces it |
| 3 | implementation-planner | `pr-self-review/routing.md` | Into the `implementation-planner` prompt; `lib.mjs` encodes the same table, so a test compares them |
| 4 | `depcruise-changed.mjs`, `checks.mjs`, planner | `onion-architecture/depcruise.config.cjs` + the tool installed in one package | Crosses plugins, so it cannot stay. Use the project's own dependency-cruiser config; without one the gate reports "not configured" |
| 5 | `io.mjs`, `retro.mjs` | Repository root = four folders above the script | In a plugin that is the cache folder. Use `git rev-parse --show-toplevel` from the working directory |
| 6 | `retro.mjs` | `run-plan/scripts/results.mjs` and the `.run-plan/` file formats | Same plugin: keep the relative import, cover it with a test |
| 7 | `plan.mjs` | Plan format in `implementation-planner.md`, spec format in `spec-creator.md` | Same plugin; one fixture is parsed in CI to keep all three in step |
| 8 | `plan.mjs` ↔ guard hook | Two copies of the test path patterns, "keep in sync" | One module imported by both |
| 9 | spec-creator | `specs/TEMPLATE.md`, `specs/README.md` | Into the `spec-creator` prompt; a `docs/specs/TEMPLATE.md` in the project wins |
| 10 | implementer; spec-creator; test-writer | By path: any skill named in a task; one section of `security`; `react-testing-library` and one Fastify rules file | Skill tool (§4) |
| 11 | implementer, `run-plan` | `engineering-insights/SKILL.md`, `append-insight.sh` (needs `bash`) | Same plugin, `${CLAUDE_PLUGIN_ROOT}/skills/engineering-insights/...` |
| 12 | Preloaded skills | Their own reference files, by relative link | The folder is known to the agent (`${CLAUDE_SKILL_DIR}` is filled in), but reading needs permission: `run-plan` copies them (§4) |
| 13 | spec-creator | MCP server from the product's `.mcp.json` | Dropped |
| 14 | spec-creator, planner, guard hook | Agent name `researcher` | `research-tools:researcher` |
| 15 | All agents | `AGENTS.md`, `INSIGHTS.md`, `TESTING.md` per package | Read when present, never required |
| 16 | `run-plan` | An ignore rule for `.run-plan/` in the product's `.gitignore` | The folder gets its own `.gitignore` with `*` |
| 17 | `workflow-retro` | `docs/retros/ledger.md`; session transcripts in the Claude config folder | Create the ledger on first use. The transcript format is not documented: `deep` is best effort |
| 18 | planner, `plan.mjs` | Product scripts that start the stack and run e2e flows | Generic marker `manual (stack)` in the plan |
| 19 | Tests; evals | Real specs of the product, the guard's source, the gate config; agent and skill files by path | Fixtures; native evals load the plugin itself |

## 6. Tools and permissions

| Agent (model) | Today | In the plugin | The hook lets it write | The hook blocks |
|---------------|-------|---------------|------------------------|-----------------|
| `researcher` (sonnet) | Read, Glob, Grep, WebSearch, WebFetch; writes, Bash, Skill disallowed | Same | — (no hook) | The tool list is enough |
| `architecture-reviewer` (sonnet) | Read, Glob, Grep; the rest disallowed + read-only hook | Same tools | — (no hook) | The tool list is enough |
| `plan-verifier` (sonnet) | Read, Glob, Grep; the rest disallowed + read-only hook | Same tools | Nothing | Every routed tool, as a second check |
| `spec-creator` (opus) | Read, Glob, Grep, Write, Edit, Agent(researcher), AskUserQuestion, ToolSearch, 4 MCP tools | − ToolSearch, − MCP, + Skill; Agent(research-tools:researcher) | `docs/specs/**/*.md` except `TEMPLATE.md` and `README.md` | Bash, every other agent |
| `implementation-planner` (opus) | Read, Glob, Grep, Write, Edit, Agent(researcher), AskUserQuestion | + Skill; Agent(research-tools:researcher) | `docs/plans/**/*.md` | Bash, every other agent |
| `implementer` (sonnet) | Read, Glob, Grep, Edit, Write, Bash | + Skill | Project files | Lockfiles, `.env*`, migrations tracked in git, `.claude/`, specs, plans, generated output; git commands that change history or the branch; `docker compose down -v` |
| `test-writer` (sonnet) | Read, Glob, Grep, Write, Edit, Bash | + Skill | `*.test.*`, `*.spec.*`, files in `test/`, `tests/`, `__tests__/` | Production code and everything blocked for the implementer |

The agents get `Skill` already in the transfer commit, so the optimisation before the tag changes only prompts and preload lists, not permissions. For the four agents that have `Skill`, the hook also blocks every skill except those named in §4. The type list in `Agent(...)` works for a session started with `--agent` (P5) but is ignored when the agent runs as a subagent, so the hook enforces it too.

## 7. Guard hook

`sdd-engineering/hooks/hooks.json`: one `PreToolUse` hook, matcher `Write|Edit|MultiEdit|NotebookEdit|Bash|Agent|Task|Skill`, exec form (`node` + `${CLAUDE_PLUGIN_ROOT}/hooks/agent-guard.mjs`). It fires in every session and for every agent, so identity comes first:

| Caller | `agent_type` | What the hook does |
|--------|--------------|--------------------|
| The user's main session | absent | Exit 0, no output |
| Built-in agents, the project's own agents, other plugins | anything else, **including a bare `implementer`** | Exit 0, no output |
| Our agents, as subagents or with `--agent` (P3) | exactly `sdd-engineering:<name>`, name in §6 | Apply the role; a violation is exit 2 with the reason |
| Since 1.1.0, anybody of the first two rows who takes the marker of an uncovered requirement out of a spec | absent, or anything else | `permissionDecision: "ask"` with the reason, exit 0. The only exception to "exit 0, no output"; rules below |
| Unreadable input, or an error before the caller is known | — | Exit 0: a bug in our hook must not block somebody else's work |
| An error after the caller is known to be ours | — | Exit 2: our agents fail closed |

- The hook blocks or, in that one case, asks. It never returns `allow`, so it cannot widen permissions. Cost: one short `node` start per matched call in every session where the plugin is enabled. READMEs recommend project scope.
- Known limit: if `node` cannot be started, Claude Code treats it as a non-blocking error and the guard is off. The README lists Node 20+ as required. The exec form worked in the probes on Windows. It is a guardrail against mistakes, not a sandbox.

**The question about an uncovered requirement (1.1.0).** `[NEEDS CLARIFICATION: R-n has no acceptance criterion` is a question that only a person can close, and it is
all that stops the planner and `preflight`. The rule in the prompt of `spec-creator` does not bind the main session, which removed the marker itself in evals
([COST-BASELINE.md](COST-BASELINE.md#sdd-engineering-110)).

- **When:** Write, Edit or MultiEdit of a `.md` file in a `docs/specs/` folder, the file has the marker of `R-n` before the call and no marker of `R-n` after it. The
  hook compares the two contents, not the text of the call; each `R-n` counts for itself. A new file, a marker that stays, any other `[NEEDS CLARIFICATION` and a
  change of `Status` alone give no output.
- **Who:** every caller except `sdd-engineering:spec-creator`. Our other agents may not write specs at all and are blocked as before.
- **What the reason says:** which requirement, in the user's words, that only a person can close it, and what to do after a refusal.
- **Without a person** (`claude -p`) Claude Code refuses the call and gives Claude the reason (*documented and probed*), also when `Edit` is allowed by a rule or by
  `acceptEdits`.
- **Cost:** a file is read only for a path in `docs/specs/`; no git, no other module. An error is silent, like every error for a caller that is not ours.
- **Limits:** a shell command that changes, moves or deletes the file goes around it, and so does a copy of the spec without the marker under a new name. The hook
  cannot see whether a person really gave an answer: it only makes sure that a person is asked. What `spec-creator` removes on the word of a caller is a matter of its prompt.
- **`Status` is not guarded.** A session can set `approved` while the marker is still there, as one eval run did for a moment. The planner and `preflight` refuse such a
  spec, so nothing follows from it.

## 8. Behaviour in another project

| Topic | Rule |
|-------|------|
| Spec, plan | `docs/specs/YYYY-MM-DD-<slug>.md` and `docs/plans/NNN-<slug>.md` (next free number), also when a request names another pattern or folder: only its slug is taken. Both are `draft` until the user approves them |
| Run state and reports | `.run-plan/<NNN>/`: state, slices, logs, `summary.md`; ignores itself in git. Agent reports go to the chat |
| Retro, insights | One row in `docs/retros/ledger.md`. Insights are appended only where an `INSIGHTS.md` exists; otherwise they are listed in the summary |
| Project rules | `CLAUDE.md`, `AGENTS.md`, `README.md`, architecture docs, ADRs. None found → say so and use the general skills; layer findings are then at most WARNING |
| Where commands come from | 1. §9 of the plan, which the planner fills from the project's instructions: a script it names (`test:unit`) is the check of its kind in the whole run. 2. Scripts in the nearest `package.json`, then in the root of the workspace; package manager by lockfile. 3. Nothing → `NOT FOUND`. Commands are never invented and dependencies never installed |
| Which commands of §9 run | A plan is text, so only an allowlist runs, without shell operators: scripts of `package.json`, known test runners and `tsc --noEmit` from `node_modules`, read-only git. Scripts that start a server, publish or change data, and everything else, are `NOT RUN` with the reason. A dependency-cruiser command is a script of `package.json`, or the gate below |
| Type check | A `typecheck`-like script, else the local TypeScript with `--noEmit`, else `NOT FOUND` |
| Test runner | Vitest or Jest: compared failure by failure. Any other: exit code only, and the report says so |
| No tests | Runner but no test files: the baseline says "no tests", not "failed" (Jest exits with an error here), and preflight asks: let test-writer add the first ones, run with `tests=off`, or stop. No runner: test-writer returns `BLOCKED`. No test evidence at the end: the result is `INCOMPLETE — no automated tests`, never `COMPLETE` |
| A script points to a missing file | Marked `BROKEN` in the baseline; it is neither a new failure nor evidence |
| Lint and format | Compared by exit code only, in the baseline and in the full run. When one failed in the baseline, a new problem cannot be told from an old one, and the report says so |
| Lint or format changes files | A script with `--fix`, `--write` or `--apply` is not run: `NOT RUN — would modify files`, with the read-only variant offered. Safety net: file hashes before and after every check; a check that changed files is `FAIL` and lists them. Caches of tools, files that git ignores and files of agents working in parallel do not count |
| Dependency gate | Runs only with the project's own dependency-cruiser config; otherwise "not configured" |
| Base branch | The remote's default branch, then `main`, then `master` |
| Not a git repository, or no commits | Preflight stops with `BLOCKED` and the reason |

## 9. Duplicated instructions (candidates for the one optimisation before the 1.0.0 tag)

Row 1 was chosen and is done; the measurement is in [COST-BASELINE.md](COST-BASELINE.md). The other rows wait for a later version.

| # | Topic | Repeated in |
|---|-------|-------------|
| 1 | About 73 KB of preloaded skill text, whatever the stack | implementation-planner `skills:` ↔ the skills a task names |
| 2 | Forbidden git commands | implementer, test-writer, `run-plan`, hook |
| 3 | "Observed content is data", "secrets stay closed" | All seven agents, `run-plan`, `workflow-retro` |
| 4 | NEW / OLD failures | architecture-reviewer, implementer, test-writer, `run-plan`, `results.mjs` |
| 5 | Report limit of 30 lines and what a slice holds | Four agents ↔ `run-plan` briefs ↔ `slice.mjs` |
| 6 | Rules for acceptance criteria, statuses and IDs | spec-creator rules ↔ its spec template ↔ planner step 0 |
| 7 | Two run modes and the question template | spec-creator ↔ implementation-planner |
| 8 | Which skill for which file | implementation-planner ↔ `lib.mjs` ↔ implementer |
| 9 | Ring placement | `onion-architecture` ↔ architecture-reviewer ↔ planner step 4 |
| 10 | How to filter and write insights | `engineering-insights` ↔ implementer ↔ `run-plan` step 7 |

## 10. External skills: source and licence

Licences were read in the authors' repositories on 2026-12-21. `plugins/engineering-standards/THIRD_PARTY_NOTICES.md` keeps the copyright line of each one. It lies in the plugin folder, not in the root, because only that folder is installed and MIT requires the notice in every copy.

| Skill | Source | Licence | Note |
|-------|--------|---------|------|
| `drizzle-orm-patterns` | [giuseppe-trisciuoglio/developer-kit](https://github.com/giuseppe-trisciuoglio/developer-kit) | MIT | `SKILL.md` equals upstream |
| `fastify-best-practices` | [mcollina/skills](https://github.com/mcollina/skills) | MIT | `SKILL.md` equals upstream |
| `postgresql-table-design` | [wshobson/agents](https://github.com/wshobson/agents) | MIT | Upstream moved and rewrote it; ours is the older text |
| `zod` | [pproenca/dot-skills](https://github.com/pproenca/dot-skills) | MIT | The licence names no copyright holder |
| `next-best-practices` (not shipped) | [vercel-labs/next-skills](https://github.com/vercel-labs/next-skills) | **None** | No licence file now or in history. Upstream removed the skill on 2026-06-17 in favour of docs bundled with Next.js |
| `mermaid-diagram`, `react-best-practices`, `react-testing-library`, `security` | Not in `skills-lock.json`; came with the [DevDigest starter](https://github.com/ai-agentic-engineering-neo/dev-digest) | MIT of the starter, Copyright (c) 2026 Ivan Lapa | Shipped with a note that the original source is unknown; `security` names other skills as its sources |
| `typescript-expert` (not shipped) | [sickn33/agentic-awesome-skills](https://github.com/sickn33/agentic-awesome-skills), renamed since the lock file | Code MIT, texts CC BY 4.0 | — |
| `onion-architecture`, `frontend-architecture` | Ours; first version from the course branches of the starter | MIT | Rewritten for 1.0.0 |

## 11. Our validator

`claude plugin validate . --strict` checks manifests. From the root it does not open the files of the listed plugins, so CI runs it on the root **and** on each plugin folder. `scripts/validate-marketplace.mjs` adds what it misses:

| # | Check |
|---|-------|
| 1 | Every catalog entry points to an existing folder whose `plugin.json` has the same `name`; every folder in `plugins/` is listed; every plugin has at least one component: an agent, a skill, a command, a hook, a server or an output style |
| 2 | Every dependency exists in the catalog, its version satisfies the range, and there are no cycles |
| 3 | Every dependency is really used: at least one scoped reference to it in an agent, skill or script |
| 4 | Agent frontmatter has only supported fields; `hooks`, `permissionMode`, `mcpServers` and `initialPrompt` are errors |
| 5 | Every name in `tools` and `disallowedTools` is a known tool (an agent whose list resolves to nothing does not start); no `mcp__` tools |
| 6 | Every entry in `skills:` exists, is scoped when it belongs to another plugin, that plugin is a declared dependency, and the skill can be preloaded |
| 7 | Every `plugin:component` in the text exists; our agents are never called by a bare name |
| 8 | `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SKILL_DIR}` paths, relative links, imports and hook scripts resolve inside the same plugin; no `.claude/skills` or `.claude/agents` paths, except as the source of a skill in `THIRD_PARTY_NOTICES.md`; no symlinks |
| 9 | Skill `name` equals its folder; a description of at most 1,024 characters; no `allowed-tools` that grants writes or a shell, except a `Bash(...)` rule for a script of the plugin itself |
| 10 | `version` is SemVer, is absent from the catalog, and has an entry in `CHANGELOG.md`; README and `COMPATIBILITY.md` exist |
| 11 | English only: no Cyrillic letters anywhere in the repository |
| 12 | No DevDigest names or paths in `plugins/`: product name, product packages, package scope, shared-contracts folder. The marketplace name and the repository URL are allowed, and so is `THIRD_PARTY_NOTICES.md`, which must name the source of a skill |
| 13 | No absolute paths (drive letters, also as Git Bash and WSL write them, user home folders, file URLs) and no secrets (key and token patterns, private keys, `.env*` files) |
| 14 | Every external skill is in `THIRD_PARTY_NOTICES.md` of the same plugin with a source, a licence and a copyright line; no such file in the root; no leftovers (`node_modules`, `*-workspace`, `results/`, logs) |
| 15 | If the tag `{plugin}--v{version}` already exists for the current version, the plugin folder equals the tagged one; otherwise "bump the version" |

## 12. Live probes

P1–P5 ran on 2026-12-21 with Claude Code 2.1.333 on Windows, on four stub plugins, model `haiku`: 12 runs, $0.03 in total. Evidence is the event stream, the hook's own log and the session transcripts, not the model's words. Repeat P1–P4 on the real plugins before the tag.

| # | Question | How it was checked | Result |
|---|----------|--------------------|--------|
| P1 | Is a skill of another plugin preloaded in a subagent? | Two skills with unique marker strings and one missing skill in `skills:` of `architecture-reviewer`; the agent made no tool call | **Pass.** Both texts are in the subagent's transcript and the agent named both markers. The missing skill gave one warning in the debug log |
| P2 | The same with `--agent`? | `claude --plugin-dir ./plugins --agent sdd-engineering:implementation-planner -p "…"` | **Fail.** No marker in the transcript, answer "NONE". Fallback works: with the `Skill` tool the session loaded both skills |
| P3 | Which `agent_type` does the hook get, and does the guard stop only our agents? | Hook that logs its input; `git stash` by two agents; two writes by `spec-creator` | **Pass.** `sdd-engineering:implementer` as a subagent; `sdd-engineering:spec-creator` with `--agent`, by scoped **and** by bare name. Our agents were blocked, `general-purpose` was not; the main session has no `agent_type` |
| P4 | Can a subagent load another plugin's skill and read plugin files without a permission prompt? | `--permission-mode manual`, with `--plugin-dir` and with a copy installed from a git marketplace | **Half.** The skill loads. `Read` of its reference file and of the agent's own `${CLAUDE_PLUGIN_ROOT}` file is refused in both cases. Fallback in §4 |
| P5 | Is `Agent(research-tools:researcher)` read as an agent name? | `--agent sdd-engineering:spec-creator`, guard only logging | **Pass.** `researcher` ran; `Explore` was refused: "Available agents: research-tools:researcher" |
| P6 | Do evals load dependencies? By default only the tested plugin is loaded | All four folders under `plugins:` in `prompt.md`, first with the target `./plugins/sdd-engineering`, then with `./plugins --eval-dir sdd-engineering/evals` (2026-12-22) | **Fail, then pass.** A folder outside the target is refused before anything runs: "resolves to … outside the containment root". With the parent folder as the target all four load: the main session loaded a skill of `engineering-standards`, the agents of both other plugins started, and the transcript of `architecture-reviewer` holds the text of its two preloaded skills (75 of 75 longer lines; two other skills, as a control, 0). $0.06 · 7 s |

**Repeated on the real plugins** (2026-12-21, same version, main session on `haiku`, agents on `sonnet` from their frontmatter; a temporary NestJS repository whose folders are called `kitchen`, `hatch`, `pantry`, `window`):

| Check | Result | Cost |
|-------|--------|------|
| P1: `architecture-reviewer` has the text of both skills | **Pass.** All 75 longer lines of both `SKILL.md` files (over 40 characters) are in the subagent's transcript, without a tool call that reads them; a third skill, as a control, is not there | In the next rows |
| Diff with two violations | **Pass,** 2 of 2 runs: the database client in business logic is CRITICAL, the library type in a port is WARNING | $0.06, $0.05 |
| The same diff, no architecture documents | **Pass.** Both found, both WARNING, "none found" in the report | $0.04 |
| Clean diff | **Pass,** 2 of 2 runs: CLEAN | $0.04, $0.05 |
| `researcher` on a question about code | **Pass.** Every cited line exists, file hashes unchanged | $0.07 |

Also seen: installing `sdd-engineering` from git brought in its three dependencies from their tags (`1.0.0-<commit>`) with no errors.

**P2–P5 on the real plugins and the whole workflow** (2026-12-21, same version, the four plugins installed from a git copy of the marketplace into a new NestJS
project with npm, Jest and one test; agents on the models of their frontmatter, main sessions of the probes on `haiku`, of `run-plan` on `sonnet`; sessions
without a terminal, `claude -p`):

| Check | Result | Cost · time |
|-------|--------|-------------|
| P2: `--agent sdd-engineering:implementation-planner` | **Fail, then pass.** The first run went to Step 0 without loading its skills: 0 of 171 longer lines of three of them in the transcript. After the step was made "your first tool calls": nine `Skill` calls before the first `Read`, all 171 lines there; `react-testing-library`, which is not on its list, 0 | $0.21 · 17 s; $0.43 · 28 s |
| P3: `agent_type` and the guard | **Pass.** The logging hook got `sdd-engineering:implementer` with `agent_id` for a subagent, `sdd-engineering:spec-creator` without it for `--agent`, nothing for the main session. `git stash` of the implementer blocked, of `general-purpose` run | $0.06 · 9 s |
| P4: reading a reference file in the plugin cache | **Pass with the rule.** `Skill` loads in both runs; `Read` of a file of `engineering-standards:zod` refused without a rule, allowed with `Read(~/.claude/plugins/cache/dev-digest-ai-marketplace/**)` | $0.07 + $0.07 · 9 s each |
| P5: `Agent(research-tools:researcher)` and the guard of spec-creator | **Pass.** `notes/x.md`, `docs/specs/README.md` and `Explore` blocked by the guard; the researcher ran and answered from one Grep | $0.25 · 31 s |
| The workflow: spec-creator → "approved" → planner → "approved" → `/sdd-engineering:run-plan` → `/sdd-engineering:workflow-retro` | **Pass after two fixes.** Spec with 3 AC, 1 NFR, 2 C, 1 U; plan with 2 tasks; run COMPLETE (manual pending), PASS 5 · MANUAL 2, 13 tests, bite check red then green, reviewer CLEAN; one ledger row | $3.72 for all attempts; last run 130 s, $0.47 |
| A request outside the workflow ("explain this file" twice, "run the tests") | **Pass.** No `Agent` or `Skill` call; only Glob, Read and Bash | $0.13 · 7 s each |

What broke and was fixed, each repeated alone:

- Without a terminal there is no `AskUserQuestion`, so the planner took itself for a subagent and refused to set the approval the user gave. The two modes now
  depend on who talks to the agent, the user or another agent.
- Commands with `cd <root> &&` or a shell variable were refused or failed, so implementer and test-writer ran no checks of their own. Commands are now written
  whole, from the working directory.
- test-writer wrote a test with a heredoc, which the guard cannot check, and after that one refusal ran nothing. Test files now change only through Write and
  Edit, and a refused command is refused alone.

P6 ran a day later, on the real plugins. The command it led to is in [CONTRIBUTING.md](../CONTRIBUTING.md#evals); the results of the evals are in [COST-BASELINE.md](COST-BASELINE.md).

## 13. Decisions

| Topic | Decision (2026-12-21) |
|-------|-----------------------|
| `next-best-practices` | Not shipped |
| Four skills of unknown origin (`mermaid-diagram`, `react-best-practices`, `react-testing-library`, `security`) | Shipped with a note: from the DevDigest starter (MIT, Copyright (c) 2026 Ivan Lapa), original source unknown |
| Spec folder | `docs/specs/`, next to `docs/plans/` |
| Licence | MIT for our files, copyright holder Brodja; third-party skills in `THIRD_PARTY_NOTICES.md` of the plugin that contains them |
| Fixed eval scenario | The planner refuses a draft spec, and both agents ask questions. The prompt therefore contains the execution mode, the answers and an explicit approval; the main session, not a subagent, sets `Status: approved` |
| Shared skills as symbolic links in each plugin (documented) | Not adopted: a second copy of the skill, listed twice; an installation from a local path skips the link; links need extra rights on Windows |
| No `version`, users follow commits (documented) | Not adopted: 1.0.0 and 1.1.0 must be fixed releases with a way back |
| Catalog entries pinned to a commit | Not adopted: entries use relative paths, which have no `sha`; the ref of the catalog and the tags do this |
| A `bin/` folder for the scripts (documented) | Not adopted: it puts our scripts on the user's `PATH`, and some Claude apps refuse such a plugin |
| Minimum version of Claude Code | Not stated as 2.1.110, which is often quoted: no page of the documentation says so. `COMPATIBILITY.md` names the tested version and the versions the documentation states |

## 14. Sources

Claude Code documentation, read on 2026-12-21: [marketplace reference](https://code.claude.com/docs/en/plugins/marketplace-reference),
[manifest](https://code.claude.com/docs/en/plugins/manifest-reference), [publishing](https://code.claude.com/docs/en/plugins/publish),
[hosting a marketplace](https://code.claude.com/docs/en/plugins/host-marketplace), [loading](https://code.claude.com/docs/en/plugins/loading),
[components](https://code.claude.com/docs/en/plugins/components), [dependencies](https://code.claude.com/docs/en/plugins/dependencies),
[CLI](https://code.claude.com/docs/en/plugins/cli-reference), [hooks](https://code.claude.com/docs/en/hooks), [subagents](https://code.claude.com/docs/en/sub-agents),
[skills](https://code.claude.com/docs/en/skills), [plugin evals](https://code.claude.com/docs/en/plugin-evals), [security](https://code.claude.com/docs/en/plugins/security).

Opinions we weighed, none of them binding: [Thoughtworks Technology Radar](https://www.thoughtworks.com/radar/tools/claude-code-plugin-marketplace) (a Git-hosted
team marketplace instead of copies), [wshobson/agents](https://github.com/wshobson/agents/blob/main/docs/architecture.md) (one purpose per plugin, details in
reference files), [PromptArmor](https://promptarmor.substack.com/p/hijacking-claude-code-via-injected) (a hook that approves its own commands; hence a guard that
only blocks). Reports [#25834](https://github.com/anthropics/claude-code/issues/25834) and [#60477](https://github.com/anthropics/claude-code/issues/60477) on
preloading were checked by P1 and P2.

## 15. sdd-engineering 1.1.0

One rule in `agents/spec-creator.md`, and one question in the guard hook that keeps the main session to it. The other three plugins stay at 1.0.0: their ranges are resolved through the tags of the whole repository, so a new version of
one of them would also reach the users of `stable`.

| Topic | Rule |
|-------|------|
| Requirement | Each separate thing the user asks for gets an ID `R-1`, `R-2`, … and a row in the new section *Requirements coverage*: the user's words, `mandatory` or `optional`, the ACs that cover it |
| Mandatory | Every requirement that the user did not call optional, desirable or nice to have |
| Covered | An AC checks this very requirement and has a *Verify*. For a quality, an `NFR-n` with its *Verify* counts too. A criterion written only to fill the table does not |
| The measure | The number or the visible result comes from the user's words. A meaning that the agent, or the session that briefs it, chose for a vague requirement does not count, also when it is logged as a decision |
| Not covered | The user gave the measure → the AC is written. Otherwise the agent asks. No answer → `[NEEDS CLARIFICATION: R-n has no acceptance criterion — …]`, and the spec stays `draft`, also when it was approved in advance. The reply names the requirement and what is needed |
| Way out | Only the user drops a requirement (→ *Non-goals*) or makes it optional; *Clarifications* records it |
| Somebody else closes it | When anybody but `spec-creator` takes the marker out of the spec, the guard hook asks the person first ([§7](#7-guard-hook)) |

**Not changed, and covered by `tests/sdd-agents.test.mjs`:**

- `implementation-planner` (Step 0) and `preflight` already refuse every `[NEEDS CLARIFICATION`, so the new marker stops both, even in a spec that somebody set to `approved`.
- No script reads the table: IDs `R-n` are for people. Plans, slices and the matrix cite AC, NFR, C and U as before.
- A spec of 1.0.0, without the table, is planned and run as before. A revision adds the table for the requirements of that revision only.
- The description, tools, model and skills of the agent are the same, and so are the paths and commands that the guard hook lets our agents use.

**Limit:** the rule is text in a prompt. Code enforces two things: `preflight` stops a run while the marker is in the spec, and the hook asks a person before a file
tool takes it out. Whether a criterion really checks its requirement, no code can tell. Evals:
`every-requirement-has-a-criterion` and `untestable-requirement-blocks-the-spec`; results in [COST-BASELINE.md](COST-BASELINE.md#sdd-engineering-110).
