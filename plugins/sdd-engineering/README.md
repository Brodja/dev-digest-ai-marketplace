# sdd-engineering

Takes a feature from a spec to reviewed code: spec → plan → implementation → tests → review → retrospective. The user approves the spec and the plan.

> **Status: in development, not released.** Components are not added yet: installing the plugin today gives you nothing.

## What it will contain

Planned for 1.0.0: five agents (`spec-creator`, `implementation-planner`, `implementer`, `test-writer`, `plan-verifier`), three skills (`run-plan`, `workflow-retro`, `engineering-insights`), a guard hook and evals.

## Install

After the release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
```

## Dependencies

`engineering-standards`, `research-tools` and `architecture-review`, all ^1.0.0, added together with the agents.

## Permissions

Some agents will write files and run commands in your project. A hook will keep each of them inside its own paths. It only blocks calls and never approves them.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
