# sdd-engineering

Takes a feature from a spec to reviewed code: spec → plan → implementation → tests → review → retrospective. The user approves the spec and the plan.

> **Status: in development, not released.** The scripts and the guard hook are here; the agents and skills that use them are not, so there is nothing to
> start yet.

## What is here

| Part | What it does |
|------|--------------|
| `hooks/` | The guard: keeps the agents of this plugin inside their own paths. It runs in every session and stays silent for every other caller |
| `skills/run-plan/scripts/` | The mechanics of a run: gate, slices, checks against a baseline. [Contract of the scripts](skills/run-plan/README.md) |
| `skills/workflow-retro/scripts/` | Numbers of a finished run: tokens, estimated cost, failures, repeated work |
| `skills/engineering-insights/scripts/` | Appends one line with evidence to an existing `INSIGHTS.md` |
| `scripts/` | Shared: what changed, which packages and checks a project has, the dependency gate |

Planned for 1.0.0: five agents (`spec-creator`, `implementation-planner`, `implementer`, `test-writer`, `plan-verifier`), the three skills (`run-plan`,
`workflow-retro`, `engineering-insights`) and evals.

## Install

After the release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
```

## Dependencies

`engineering-standards` and `research-tools`, both ^1.0.0. `architecture-review` ^1.0.0 comes with the agents.

Needed on the machine: Node.js 20+ and git; `bash` for `append-insight.sh` (Git Bash on Windows). If `node` cannot be started, the guard is off.

## Permissions

Some agents will write files and run commands in your project. The hook keeps each of them inside its own paths. It only blocks calls and never approves
them. It is a guardrail against mistakes, not a sandbox: a shell command can still write any file.

The scripts run the checks of your project (`typecheck`, `lint`, tests) and commands of an approved plan from a fixed list. They never install anything.

## Files in your project

| Path | Content |
|------|---------|
| `.run-plan/<NNN>/` | State, logs and slices of a run; ignores itself in git |
| `docs/retros/ledger.md` | One row per retrospective, created on first use |
| An existing `INSIGHTS.md` | New lines at the end |

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
