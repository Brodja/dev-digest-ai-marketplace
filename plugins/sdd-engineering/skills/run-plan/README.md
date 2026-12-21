# run-plan — scripts and their contract

The scripts do the mechanics of a run: whether a plan can start, what each agent gets, which checks pass, which files changed. The skill and the
agents rely on what is written here: names, arguments, exit codes and file formats. Change this page together with the scripts.

- Requirements: Node 20+ and git. The scripts never install anything, never use the network and never change the project outside `.run-plan/`.
- They run from any folder of the project; the root comes from git. Paths in arguments count from the working directory, then from the root.
- In a skill call them as `node "${CLAUDE_SKILL_DIR}/scripts/<name>.mjs"`, in an agent as `node "${CLAUDE_PLUGIN_ROOT}/skills/run-plan/scripts/<name>.mjs"`.

## Order of a run

`preflight` → `checks baseline` → per implementer: `slice --tasks`, then `checks related --tasks` → `checks owns` → per test-writer:
`slice --handoff --side`, then `checks related --files` → `checks owns --allow-tests` → `checks full` → reviews → per fix round: `checks snapshot`,
the fixes, `checks delta`, `checks related --delta` → `checks full` again → `summary.md`.

## Commands

| Script | Arguments | Exit code |
|--------|-----------|-----------|
| `preflight.mjs` | `<plan.md> [--mode single] [--accept-dirty] [--tests write\|off]` | 0 OK, state written · 1 BLOCKED, with the reasons · 2 the user decides (`decide` lines), or a usage error |
| `slice.mjs` | `<plan.md>` and one of `--tasks T1,T2`, `--handoff [--side <package>]`, `--ids AC-1,C-2`; then `[--agent <name>] [--run <id>]` | 0 done · 2 usage error, unknown task or side, no spec |
| `checks.mjs baseline` | `[--packages a,b]` | 0 recorded · 1 a check changed files · 2 a tool is missing |
| `checks.mjs related` | one of `--tasks T1,T2`, `--files <f…>`, `--changed`, `--delta` | 0 nothing new · 1 NEW or unclassified failure, or a check changed files · 2 a tool is missing |
| `checks.mjs full` | `[--packages a,b] [--it]` | as `related`; a FAIL of a §9 check is also 1 |
| `checks.mjs owns` | `[--tasks T1,T2] [--allow-tests]` | 0 none untraced · 1 a changed file belongs to no task |
| `checks.mjs changed`, `snapshot`, `delta` | — | 0 |

- Every `checks.mjs` command needs `--plan <plan.md>` or `--run <id>`. Exit 2 is also any usage or setup error, with one line on stderr.
- `--packages` and `--side` take a folder (`packages/api`) or a package name (`@shop/api`).
- `slice --agent <name>` writes the slice to a file and prints one line; the brief of the agent names that file.

**Questions of preflight** (exit 2). Ask the user, then run it again with the flag of the answer, or stop:

| `decide` line | Flags |
|---------------|-------|
| The working tree has other changes | `--accept-dirty`: they count as there before the run |
| A package has a runner but no tests | `--tests write`: test-writer adds the first ones · `--tests off`: a run without test-writer |

A package without any test runner is a `warn` line: test-writer can only return BLOCKED there.

## Checks

Packages come from one `package.json` or from the workspaces of npm, yarn and pnpm, the package manager from the lockfile. A file belongs to the
nearest package. A change in a package also checks the packages that depend on it (`related` only type-checks them). A member without a script uses the
one of the root. When §9 of the plan names a script (`npm run test:unit`), that script is the check of its kind in the whole run.

| Kind | What runs |
|------|-----------|
| `typecheck` | A script such as `typecheck` or `type-check`, else the local TypeScript with `--noEmit` |
| `lint`, `format` | A read-only script of that kind; only in `baseline` and `full` |
| `test` | Vitest and Jest directly, compared failure by failure. Any other runner through its script: exit code only, and the line says so |

One line per check, in one of these states:

| State | Meaning | Counts as |
|-------|---------|-----------|
| `exit N · …` | It ran. Failures are NEW or OLD against the baseline; without one they are unclassified | NEW and unclassified: a failure |
| `NO TESTS` | A runner, but no test files | Neither a failure nor evidence |
| `NOT FOUND` | The project has no such check | Neither |
| `NOT RUN — would modify files` | The script has `--fix`, `--write` or `--apply`; a read-only variant is offered | Neither |
| `NOT RUN — … is not installed` | A tool is missing. The user installs it, then the command is repeated | Exit 2 |
| `BROKEN` | A script points to a missing file | Neither, if it was broken in the baseline |

- A check that ran in the baseline and does not run any more is NEW.
- **Changed files.** The project is compared before and after every check. A check that changed files is a `FAIL` with the list. Caches (`*.tsbuildinfo`,
  `.eslintcache`) do not count, and neither do files of other tasks while agents work in parallel.
- **Evidence.** `full` ends with an `evidence:` line. `evidence: none` means that the result can only be `INCOMPLETE — no automated tests`.
- A check stops after 15 minutes.

**§9 of the plan.** `full` also runs the other commands of §9, without a shell, and prints `§9 check PASS | FAIL | INFO | NOT RUN | BROKEN`.

| Allowed | Not run, with the reason |
|---------|--------------------------|
| Scripts of `package.json`, through the package manager | Installing and publishing; scripts that start a server, publish or change data (`dev`, `deploy`, `db:generate`, …) |
| Vitest, Jest, Mocha, AVA, tap, Playwright, `node --test`, `tsc --noEmit`, from `node_modules` | Watch mode, snapshot updates, a tool that is not installed. `npx` never downloads |
| git: `diff`, `ls-files`, `status`, `grep`, `log`, `show`, `rev-parse`, `merge-base` | Everything else, and options that write a file or open a pager |
| | `&&`, `;`, `\|`, `>`, `$`, variables in front of a command; any other program; manual and stack lines |

`PASS` needs an expectation in the line: "prints nothing", or "0 errors, ≤ 20 warnings". Without one an exit code 0 is `INFO`.
Integration tests (a script or a path with `int`, `integration` or `it` in its name) run when §9 names them, or with `--it`.

## What the scripts read in a plan and a spec

| Place | Form |
|-------|------|
| Plan file | `docs/plans/NNN-<slug>.md` |
| Plan header, first 8 lines | `Status: approved` · `Mode: multi-agent` or `single-agent` · `Spec: SPEC-… · Path: [text](link)` |
| §4 | Optional path aliases: `` `CE/` = `web/src/CartEditor/` `` |
| §6 | Contracts; copied to every implementer |
| §8 | `### Implementer A — …` groups, `#### T1 — title` tasks with the fields **AC**, **Owns**, **Depends on**, **Skills**, **INSIGHTS**, **Acceptance**, **Verify**. Paths of *Owns* in backticks: a file, a folder or a glob |
| §9 | One command per bullet, in backticks; `manual (stack): …` for what needs the running application |
| §10 | `- test-writer: **H1** → AC-1 — unit — …`, ranges `**H1**...**H4** AC-1...AC-4`. An item goes to the package its text names (folder or name), else to the packages of the tasks that cite its IDs. `… · check · …` is a command of §9, not a test |
| §12 | `- **Decisions:** …` with `→ T1` or `T1…T3`; a decision that names no task goes to all of them |
| §13 | Table with the ID in the first column; workflow-retro counts it |
| Spec | `Status:`, `Spec ID:`, items `- **AC-1** …` (also NFR, EC, U), contract rows `\| C-1 \| …`, open markers `[NEEDS CLARIFICATION` |

*Skills* takes full names (`engineering-standards:zod`); a bare name means engineering-standards.

A task in §8, exactly as the scripts read it:

```markdown
### Implementer A — API
#### T1 — Contract and route
- **Surface:** packages/api · **AC:** AC-1, C-1 (NFR-1)
- **Owns:** `packages/api/src/orders/` (*new*), `packages/api/src/app.ts`
- **Depends on:** —
- **Skills:** engineering-standards:onion-architecture, engineering-standards:zod
- **INSIGHTS:** —
- **Steps:** 1. Add the contract. 2. Add the route.
- **Acceptance:**
  - [ ] `GET /orders` answers with the shape of C-1
- **Verify:** `npm test -- orders`
```

- The colon may stand inside or outside the bold text: `**Owns:**` and `**Owns**:` are the same field.
- A field ends at the next field of the same line. Indented lines under it belong to it.
- A single-agent plan has no `### Implementer` headings. Only paths in backticks count in *Owns*.

## State: `.run-plan/<NNN>/`

`.run-plan/` has its own `.gitignore`. `--run <id>` uses another folder name, for a run by hand.

| Path | Written by | Holds |
|------|------------|-------|
| `state.json` | `preflight` | See below |
| `refs/<plugin>/<skill>/` | `preflight` | Reference files of the skills that the tasks name and that implementer and test-writer preload, without `SKILL.md` and without the skills of this plugin. Slices list the folders |
| `slices/<agent>.md` | `slice --agent` | The part of the plan and the spec for one agent |
| `baseline.json` | `checks baseline` | `packages.<folder>.<kind>`: `{ state, exit, summary, keys }`, where `keys` are the OLD failures; `broken`: `[{ pkg, script, file }]`; `createdAt`, `sha`, `it` |
| `logs/` | `checks` | `<time>-<package>-<kind>.log`, and `.json` for the report of Vitest or Jest; `<time>-check-<n>.log` for §9 |
| `snapshots/<n>.json` | `checks snapshot` | Content hash per changed file; one per fix round |
| `summary.md` | the orchestrator | The final report. workflow-retro reads `**Result:** COMPLETE \| COMPLETE (manual pending) \| INCOMPLETE — PASS n · PARTIAL n · MISSING n · MANUAL n · open findings n · rounds r/R` and `INCOMPLETE — no automated tests` |

Copying `refs/` needs an installed plugin. With `--plugin-dir`, or without the `claude` command, preflight prints `refs skipped: <reason>` and goes on.

`state.json`:

```json
{
  "format": 1,
  "plan": "docs/plans/001-totals.md",
  "nnn": "001",
  "spec": "docs/specs/2026-12-20-totals.md",
  "specId": "SPEC-2026-12-20-totals",
  "startSha": "24f92e8…",
  "createdAt": "2026-12-21T10:00:00.000Z",
  "parallel": true,
  "sequentialReason": null,
  "run": { "A": ["T1", "T2"], "B": ["T3"] },
  "packages": ["packages/api", "packages/web"],
  "tests": { "mode": "on", "packages": { "packages/api": { "runner": "vitest", "files": 12 }, "packages/web": { "runner": null, "files": 0 } } },
  "it": false,
  "manualChecks": 1,
  "stackChecks": ["manual (stack): open the order page"],
  "testSides": { "packages/api": ["H1", "H2"], "packages/web": ["H2"] },
  "testWaves": [["packages/api", "packages/web"]],
  "refs": { "skills": { "engineering-standards:zod": 45 }, "missing": [], "skipped": null },
  "dirtyAtStart": []
}
```

- `run`: one implementer per key. A sequential run has the single key `single`, and `sequentialReason` says why.
- `tests.mode`: `on`, `write` (the user asked for the first tests) or `off` (start no test-writer).
- `testSides`: one test-writer per package, with its §10 items. `testWaves`: who runs at the same time, at most two.
- `dirtyAtStart`: files that are left out of every list of changed files.

## Scripts outside this skill

| Script | Use |
|--------|-----|
| `${CLAUDE_PLUGIN_ROOT}/scripts/scope.mjs [base]` | Changed files with package, added lines, tags and skills, and the hard flags. `HEAD` = the uncommitted changes of the run. Exit 0 or 2 |
| `${CLAUDE_PLUGIN_ROOT}/scripts/depcruise-changed.mjs [base]` | The dependency gate, only with the project's own dependency-cruiser config; otherwise `not configured`. Exit 0 or 2 |
| `${CLAUDE_PLUGIN_ROOT}/skills/engineering-insights/scripts/append-insight.sh <folder> <category> "<insight>" "<path:line>"` | One line into an existing `INSIGHTS.md`. Exit 0 appended · 2 refused · 3 the evidence is already there |

Without an argument the base is the default branch of the remote, then `main`, then `master`.

## Files

`plan.mjs` (plan, spec, slices, preflight report), `results.mjs` (tool output, log names, verdicts) and `commands.mjs` (the §9 allowlist) only read;
`io.mjs` and `refs.mjs` hold the file access. Shared with the guard hook and scope.mjs: `scripts/paths.mjs` (test paths, lockfiles, migrations) and
`scripts/project.mjs` (packages and checks). The tests are in `tests/` of the repository, not in the plugin.

## Known limits

- `related` finds tests through static imports, as Vitest and Jest do; `full` runs the rest.
- A script that writes files without one of the known flags is only found out after it ran, by the comparison of files. Ignored files are not compared.
- An exit code cannot tell a new problem from an old one: when lint failed in the baseline, a new lint error stays invisible, and the line says so.
- Checks run with `CI=1`, so that nothing waits for input: a test whose snapshot is not in the project yet fails instead of writing it.
- Yarn Plug'n'Play has no `node_modules`: tests run through the script, exit code only.
