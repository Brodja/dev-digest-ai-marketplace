# sdd-engineering

Takes a feature from a spec to reviewed code: spec → plan → implementation → tests → review → retrospective. You approve the spec and the plan; the
agents do the rest and stop for you at the checkpoints.

> **Status: released.** Versions and what changed in each: [CHANGELOG.md](CHANGELOG.md). Seven evals are in `evals/`. [How to run them](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/CONTRIBUTING.md#evals).
> A spec and a plan for one small endpoint cost about $1.06 by the list prices of 2026-12-22 ([measurement](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/docs/COST-BASELINE.md)).

## How it works

```mermaid
flowchart TD
  you(["You, in the main session"])
  spec["1. spec-creator<br/>docs/specs/YYYY-MM-DD-slug.md"]
  plan["2. implementation-planner<br/>docs/plans/NNN-slug.md"]
  subgraph run ["3. /sdd-engineering:run-plan — state in .run-plan/NNN/"]
    pre["preflight + baseline"] --> impl["implementer"]
    impl --> tests["test-writer, one per package"]
    tests --> full["all checks of the plan"]
    full --> arch["architecture-reviewer"]
    full --> verify["plan-verifier"]
    arch --> check{"checkpoint"}
    verify --> check
    check -->|"fix round, at most 2"| impl
    check --> summary["summary.md"]
  end
  retro["4. /sdd-engineering:workflow-retro<br/>row in docs/retros/ledger.md"]
  you --> spec -->|"you approve the spec"| plan -->|"you approve the plan"| pre
  summary --> retro
```

| Step | Who | Writes | You decide |
|------|-----|--------|------------|
| 1. Spec | `spec-creator` (opus). Asks about gaps and edge cases, proposes, never decides for you. Leaves no mandatory requirement without an acceptance criterion | `docs/specs/YYYY-MM-DD-<slug>.md`, `Status: draft` | The answers, then "approved" |
| 2. Plan | `implementation-planner` (opus). Refuses a draft spec or one with an open `[NEEDS CLARIFICATION]` | `docs/plans/NNN-<slug>.md`, `Status: draft` | Single- or multi-agent, other questions, then "approved" |
| 3. Run | `/sdd-engineering:run-plan` in your session, with `implementer`, `test-writer`, `plan-verifier` (sonnet) and `architecture-review:architecture-reviewer` | Code and tests in your working tree; `.run-plan/<NNN>/` | A dirty tree, first tests, whether to go on after a failed gate, which findings to fix |
| 4. Retro | `/sdd-engineering:workflow-retro` in the same session | One row in `docs/retros/ledger.md` | Which actions to take |

Nothing is committed, pushed or merged: you review `git diff` and commit. `spec-creator` and `implementation-planner` set `approved` only when you say so in the
conversation, or you edit the line yourself. `run-plan` and `workflow-retro` start only when you type them.

### Requirements coverage

Since 1.1.0 every spec has a table with each of your requirements, in your words, and the criteria that check it:

| ID | Requirement, in the user's words | Kind | AC |
|----|----------------------------------|------|----|
| R-1 | "an unknown id gives 404" | mandatory | AC-2 |
| R-2 | "nice to have: the year of the edition" | optional | — |
| R-3 | "the page has to be pleasant to use" | mandatory | [NEEDS CLARIFICATION: R-3 has no acceptance criterion — what would show that it is pleasant] |

- A requirement is mandatory unless you call it optional or nice to have.
- Row R-3 keeps the spec in `draft`, also when you approved it in advance, and the planner and `run-plan` refuse it. The agent does not make up a criterion for you, also when
  you asked it to decide the rest itself, or when the session that started it did.
- Three ways on: say how to check the requirement, drop it (it becomes a non-goal), or make it optional.
- When Claude itself or another agent tries to take that marker out of the spec, Claude Code asks you first and shows the requirement. Confirm only if you gave the
  answer. How it works and what goes around it: [the guard hook](#the-guard-hook).
- A spec written with 1.0.0 has no such table and works as before.

## Install

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
```

This also installs `engineering-standards`, `research-tools` and `architecture-review`. The stable channel offers a release that has proved itself, not always
the latest: [how to use it](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/docs/RELEASES.md#stable-channel).

To try the plugins from a clone of the repository: `claude --plugin-dir ./plugins`. Then the skills' reference files are not copied for the agents
(`refs skipped` in preflight), and the agents work from the text of the skills.

## Examples

```bash
claude --agent sdd-engineering:spec-creator
```

```text
GET /books/:id should return one book; an unknown id gives 404 with "Book <id> not found".
```

You answer its questions and say "approved". Then:

```bash
claude --agent sdd-engineering:implementation-planner
```

```text
Plan docs/specs/2026-12-21-get-book-by-id.md.
```

You choose the mode, read the plan, say "approved". Then, in a normal session:

```text
/sdd-engineering:run-plan docs/plans/001-get-book-by-id.md
/sdd-engineering:workflow-retro deep run-plan=001
```

`run-plan` takes `tests=off`, `rounds=0-2`, `review=opus`, `mode=single` and `extra=<paths>`; sentences after the arguments are your answers in advance, for a
session without a terminal (`claude -p`). Both planning agents also work as subagents: then they return their questions to the session that started them.

## Files in your project

| Path | Content | Written by |
|------|---------|------------|
| `docs/specs/YYYY-MM-DD-<slug>.md` | The spec. A `docs/specs/TEMPLATE.md` of your own is read first; `TEMPLATE.md` and `README.md` there stay yours | `spec-creator` |
| `docs/plans/NNN-<slug>.md` | The plan, next free number | `implementation-planner` |
| `.run-plan/<NNN>/` | State, baseline, slices of the plan for each agent, logs of the checks, `summary.md`. Ignores itself in git | `run-plan` and its scripts |
| `docs/retros/ledger.md` | One row per retrospective, created on first use | `workflow-retro` |
| An existing `INSIGHTS.md` | New lines at the end. A folder without one gets none: the candidates are listed in the summary | `test-writer`, `run-plan` |

## Agents and what they may do

| Agent | Model | Tools | The guard lets it write |
|-------|-------|-------|-------------------------|
| `spec-creator` | opus | Read, Glob, Grep, Write, Edit, Skill, `research-tools:researcher`, AskUserQuestion | `docs/specs/**/*.md` except `TEMPLATE.md` and `README.md`. No shell |
| `implementation-planner` | opus | The same | `docs/plans/**/*.md`. No shell |
| `implementer` | sonnet | Read, Glob, Grep, Edit, Write, Bash, Skill | Project files, except lockfiles, `.env*`, migrations already in git, `.claude/`, `docs/specs/`, `docs/plans/` and generated output |
| `test-writer` | sonnet | The same | Only test files: `*.test.*`, `*.spec.*`, files in `test/`, `tests/`, `__tests__/`; the same exceptions |
| `plan-verifier` | sonnet | Read, Glob, Grep | Nothing |

The four agents with `Skill` may load the skills of `engineering-standards` and `sdd-engineering:engineering-insights`, nothing else. The two planning agents may
start `research-tools:researcher` and no other agent.

## The guard hook

`hooks/hooks.json` starts `hooks/agent-guard.mjs` before every Write, Edit, NotebookEdit, Bash, Agent and Skill call, in every session, while the plugin is
enabled.

- For the main session and for any agent that is not one of the five above it does nothing, with the one exception below: exit 0, no output. That costs one short
  `node` start per call.
- **The exception, since 1.1.0:** when Write, Edit or MultiEdit would take `[NEEDS CLARIFICATION: R-n has no acceptance criterion` out of a `.md` file in
  `docs/specs/`, the hook makes Claude Code ask you, whoever makes the change, except `spec-creator`. The question names the requirement in your words. It compares the
  file before and after the change, so any other edit of a spec, its `Status` and other open markers raise no question.
  - Without a person, in `claude -p`, the change is refused and Claude reads why.
  - It does not see a change through the shell (`sed`, `mv`, a script) or a copy of the spec under a new name, and it cannot know whether you really gave an answer.
    Your confirmation is what counts.
- For our agents it applies the table above. For `implementer` and `test-writer` it also blocks git commands that change history, the branch or the working tree
  (`commit`, `push`, `checkout`, `reset`, `stash`, …) and `docker compose down -v`; read-only git is fine.
- It blocks our agents and asks in that one case. It never approves a call, never changes settings and never uses the network. It is a guardrail against mistakes, not a sandbox: a shell
  command can still write any file.
- If `node` cannot be started, Claude Code treats the hook as a failed hook that does not block, and the guard is off. Install with `--scope project`, so that it
  runs only in the projects that use it.

## Commands, tests and checks

The scripts take everything from your project; nothing is installed and nothing goes to the network.

| Situation | What happens |
|-----------|--------------|
| Which commands | The ones §9 of the plan names (the planner takes them from your instructions and `package.json`), else the scripts of the nearest `package.json`, then of the root. Package manager by lockfile |
| Commands that may run | Scripts of `package.json`, known test runners, `tsc --noEmit`, read-only git, without shell operators. Scripts that start a server, publish or change data, and those with `--fix` or `--write`, are `NOT RUN` with the reason |
| No such check | `NOT FOUND`: neither a failure nor evidence |
| A runner, but no tests | Preflight asks: test-writer adds the first ones, the run goes on without tests, or it stops |
| No runner | test-writer returns `BLOCKED`; nothing is installed |
| No test evidence at the end | The result is `INCOMPLETE — no automated tests`, never `COMPLETE` |
| A check that needs the running application | A `manual (stack)` line in §9: listed before the run and in the summary, never run by an agent |
| Failures that were there before | Recorded in the baseline as OLD; only NEW failures count. Vitest and Jest are compared failure by failure, other runners by exit code |
| No dependency-cruiser config | The dependency gate says `not configured` |
| No `CLAUDE.md`, `AGENTS.md` or architecture documents | The agents say so and use the general skills; layer findings of the reviewer are then at most WARNING |

Contract of the scripts: [skills/run-plan/README.md](skills/run-plan/README.md). Metrics of the retro: [skills/workflow-retro/README.md](skills/workflow-retro/README.md).

## Permissions

The agents read files of the installed plugins (the reference files of a skill) and run the scripts of this plugin. Claude Code asks you each time unless you
allow it. Optional rules for `.claude/settings.json` of the project:

```json
{
  "permissions": {
    "allow": [
      "Read(~/.claude/plugins/cache/dev-digest-ai-marketplace/**)",
      "Bash(node *sdd-engineering*scripts*)"
    ]
  }
}
```

The first rule lets the agents read the skills' files without asking; with the stable channel the folder is `dev-digest-ai-marketplace-stable`. The second lets
them run the scripts of this plugin, which only read, run the checks of your project and write to `.run-plan/`. test-writer also runs one test file with the test script of your project (`npm test -- <file>`, `npx jest <file>`): add those
commands, and the type check, if they should run without a question too. Both rules and these commands were checked in a live run.

## Requirements

Node.js 20 or later and git; `bash` for `append-insight.sh` (Git Bash on Windows). Details and what was checked: [COMPATIBILITY.md](COMPATIBILITY.md).

More: [changelog](CHANGELOG.md).
