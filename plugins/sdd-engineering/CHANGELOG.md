# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org/).

## 1.0.0 — unreleased

### Added

- Agents `spec-creator` and `implementation-planner`: a spec with EARS acceptance criteria in `docs/specs/`, then a plan with tasks, owned paths and checks in
  `docs/plans/`. Both ask before they decide, and set `approved` only when you say so. As the session (`--agent`) they load their skills first.
- Agents `implementer`, `test-writer` and `plan-verifier`, started by `run-plan`.
- Skill `/sdd-engineering:run-plan`: preflight, baseline, implementation, tests, the review of `architecture-review` in parallel with plan-verifier, a checkpoint,
  at most two fix rounds, `summary.md`. Starts only when you type it.
- Skill `/sdd-engineering:workflow-retro`: tokens, estimated cost, failures and repeated work of a run, 3–5 actions, a row in `docs/retros/ledger.md`. Starts only
  when you type it.
- Skill `engineering-insights`: reads and appends to `INSIGHTS.md` files, in any folder that has one.
- Guard hook: keeps the five agents inside their own paths and ignores every other caller.
- Scripts for a project with one package or with npm, yarn or pnpm workspaces; Vitest and Jest failure by failure, other runners by exit code.
- Dependencies `engineering-standards`, `research-tools` and `architecture-review`, all ^1.0.0.
