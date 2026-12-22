# engineering-standards

One source of engineering rules for people and agents: ten skills about architecture layers, a TypeScript stack, tests, security and diagrams.

> **Status: released.** Versions and what changed in each: [CHANGELOG.md](CHANGELOG.md). Two evals are in `evals/`. [How to run them](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/CONTRIBUTING.md#evals).

## Skills

Claude loads a skill by itself when the task matches its description. You can also call one by its full name, for example `/engineering-standards:zod`.

| Skill | When to use | Origin |
|-------|-------------|--------|
| `onion-architecture` | Placing or reviewing backend code: which layer a file belongs to, which way imports may point, ports and adapters | Ours |
| `frontend-architecture` | Placing, moving or splitting React and Next.js files: page, section or shared component, data layer, imports | Ours |
| `fastify-best-practices` | Building or debugging a Fastify server: routes, plugins, schemas, errors, tests | [mcollina/skills](https://github.com/mcollina/skills), unchanged |
| `drizzle-orm-patterns` | Schemas, queries, relations, transactions and migrations with Drizzle ORM | [giuseppe-trisciuoglio/developer-kit](https://github.com/giuseppe-trisciuoglio/developer-kit), one change |
| `postgresql-table-design` | Designing or reviewing a PostgreSQL schema: types, constraints, indexes | [wshobson/agents](https://github.com/wshobson/agents), unchanged; an older text |
| `zod` | Writing or reviewing Zod schemas, parsing and error handling | [pproenca/dot-skills](https://github.com/pproenca/dot-skills), one change |
| `react-best-practices` | Writing or reviewing components, hooks and state | Original source unknown, unchanged |
| `react-testing-library` | Component and hook tests with React Testing Library and Vitest | Original source unknown, unchanged |
| `security` | Security review by the OWASP Top 10; examples use React, Express, MongoDB and JWT | Original source unknown, one change |
| `mermaid-diagram` | Diagrams in Markdown: flow, sequence, class, ER, state | Original source unknown, one change |

Licences, copyright holders and every change we made to other people's text: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Install

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install engineering-standards@dev-digest-ai-marketplace --scope project
```

The stable channel offers a release that has proved itself, not always the latest: [how to use it](https://github.com/Brodja/dev-digest-ai-marketplace/blob/main/docs/RELEASES.md#stable-channel).
To try the plugin from a clone of the repository: `claude --plugin-dir ./plugins/engineering-standards`.

## Examples

- "Design the orders table" → `postgresql-table-design`
- "Where should the call to the payment provider live?" → `onion-architecture`
- "This component is 400 lines long, split it" → `frontend-architecture` and `react-best-practices`
- "Draw the login flow as a sequence diagram" → `mermaid-diagram`

Both architecture skills start by reading the documents of your project (`CLAUDE.md`, `AGENTS.md`, architecture documents) and map their layers onto your folders. Your documents win over the skill.

`onion-architecture` contains an example configuration for [dependency-cruiser](https://github.com/sverweij/dependency-cruiser). It is a file to copy and edit; the plugin does not install or run the tool.

## Dependencies

None.

## Permissions

Skills only: no hooks, no scripts that run on their own, no network access, no `allowed-tools`. A skill does not widen what Claude may do: writes and commands are confirmed as usual.

The detailed files of a skill (`references/`, `rules/`, `layer-map.md` and so on) are outside your project, so Claude may ask for permission to read them.

## Limits

- The rules are for TypeScript projects. The two architecture skills are useful in other languages, but their examples are in TypeScript.
- A subagent that preloads a skill gets only its `SKILL.md`, not the detailed files.

More: [changelog](CHANGELOG.md), [compatibility](COMPATIBILITY.md).
