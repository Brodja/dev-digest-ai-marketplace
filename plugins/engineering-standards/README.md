# engineering-standards

One source of engineering rules that people and agents of the other plugins use.

> **Status: in development, not released.** Components are not added yet: installing the plugin today gives you nothing.

## What it will contain

Planned for 1.0.0: ten skills: `onion-architecture`, `frontend-architecture`, `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`, `zod`, `react-best-practices`, `react-testing-library`, `security`, `mermaid-diagram`.

## Install

After the release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install engineering-standards@dev-digest-ai-marketplace --scope project
```

## Dependencies

None.

## Permissions

Skills only. No hooks, no scripts that run on their own, no network access.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
