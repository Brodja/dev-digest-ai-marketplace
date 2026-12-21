# research-tools

Answers one concrete question about the repository or the public web and returns a report with evidence.

> **Status: in development, not released.** Components are not added yet: installing the plugin today gives you nothing.

## What it will contain

Planned for 1.0.0: one agent, `researcher`.

## Install

After the release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install research-tools@dev-digest-ai-marketplace --scope project
```

## Dependencies

None.

## Permissions

The agent can read files and search the web. It cannot write files or run commands.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
