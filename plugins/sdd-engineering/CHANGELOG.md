# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## 1.1.0 — 2026-12-22

### Added

- `spec-creator` does not finish a spec while a mandatory requirement has no acceptance criterion:
  - A new section of the spec, *Requirements coverage*, lists each of your requirements as `R-1`, `R-2`, … with your words, `mandatory` or `optional`, and the
    criteria that check it. A requirement is mandatory unless you call it optional or nice to have.
  - A mandatory requirement that nothing in your request makes checkable becomes a question. Without an answer the spec holds
    `[NEEDS CLARIFICATION: R-n has no acceptance criterion — …]` and stays `draft`, also when you approved it in advance or asked the agent to decide
    the rest itself. The reply names the requirement and what is needed from you: the missing measure, or your word that it is dropped or optional.
- Guard hook: before anybody but `spec-creator` takes the marker of such a requirement out of a spec with Write, Edit or MultiEdit, Claude Code asks you and
  names the requirement. In `claude -p`, where nobody can answer, the change is refused. This is the only case in which the hook reacts to your own session; a change
  through the shell goes around it.
- Evals `every-requirement-has-a-criterion` and `untestable-requirement-blocks-the-spec`.

Nothing to migrate: specs of 1.0.0 have no such section and are planned and run as before. The planner, `run-plan` and the dependencies did not change.

## 1.0.0 — 2026-12-22

### Added

- Agents `spec-creator` and `implementation-planner`: a spec with EARS acceptance criteria in `docs/specs/`, then a plan with tasks, owned paths and checks in
  `docs/plans/`. Both ask before they decide, and set `approved` only when you say so.
- `spec-creator` starts on a plain request for a feature, before code is written. Bug fixes, questions and changes that you
  explicitly want without a spec do not start it.
- File names are always `docs/specs/YYYY-MM-DD-<slug>.md` and `docs/plans/NNN-<slug>.md`. When a request names another pattern or folder, the agents take only
  the slug and say so.
- `implementation-planner` reads `package.json` first and loads only the skills your project needs.
- Agents `implementer`, `test-writer` and `plan-verifier`, started by `run-plan`.
- Skill `/sdd-engineering:run-plan`: preflight, baseline, implementation, tests, the review of `architecture-review` in parallel with plan-verifier, a checkpoint,
  at most two fix rounds, `summary.md`. Starts only when you type it.
- Skill `/sdd-engineering:workflow-retro`: tokens, estimated cost, failures and repeated work of a run, 3–5 actions, a row in `docs/retros/ledger.md`. Starts only
  when you type it.
- Skill `engineering-insights`: reads and appends to `INSIGHTS.md` files, in any folder that has one.
- Guard hook: keeps the five agents inside their own paths and ignores every other caller.
- Scripts for a project with one package or with npm, yarn or pnpm workspaces; Vitest and Jest failure by failure, other runners by exit code.
- Evals: a feature request starts the spec, a question about code starts nothing, a small change without a spec is just made, a draft spec is refused,
  and a fixed scenario for quality and cost.
- `workflow-retro` estimates cost by the list prices of 2026-12-22, Opus 5.6 and Sonnet 5.6 included.
- Dependencies `engineering-standards`, `research-tools` and `architecture-review`, all ^1.0.0.
