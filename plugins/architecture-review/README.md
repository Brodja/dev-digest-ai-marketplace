# architecture-review

Reviews the added lines of a change set: layer direction, contracts, coupling, leaking vendor types.

> **Status: in development, not released.** Components are not added yet: installing the plugin today gives you nothing.

## What it will contain

Planned for 1.0.0: one agent, `architecture-reviewer`, with its severity scale, and evals.

## Install

After the release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install architecture-review@dev-digest-ai-marketplace --scope project
```

## Dependencies

`engineering-standards` ^1.0.0, added together with the agent.

## Permissions

The agent can only read files. The caller gives it the change set.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
