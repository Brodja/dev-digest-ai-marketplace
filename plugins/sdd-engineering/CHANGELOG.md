# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## 1.0.0 — unreleased

### Added

- Agents `spec-creator` and `implementation-planner`: a spec with EARS acceptance criteria in `docs/specs/`, then a plan with tasks, owned paths and checks in
  `docs/plans/`. Both ask before they decide, and set `approved` only when you say so.
- `spec-creator` starts on a plain request for a feature, before code is written. Bug fixes, questions and changes that you
  explicitly want without a spec do not start it.
- File names are always `docs/specs/YYYY-MM-DD-<slug>.md` and `docs/plans/NNN-<slug>.md`. When a request names another pattern or folder, the agents take only
  the slug and say so.
- `implementation-planner` reads `package.json` first and loads only the skills your project needs, instead of nine for every project. A spec and a plan for a
  small endpoint cost about 10% less, a refused draft about half.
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
- `workflow-retro` knows the prices of Opus 5.6 and Sonnet 5.6 (checked on 2026-12-22).
- Dependencies `engineering-standards`, `research-tools` and `architecture-review`, all ^1.0.0.
