# dev-digest-ai-marketplace

A marketplace of Claude Code plugins for spec-driven development. **Status: in development, nothing is released yet.**

| Plugin | Purpose | Depends on | Status |
|--------|---------|------------|--------|
| [`engineering-standards`](plugins/engineering-standards/README.md) | Ten shared engineering skills | — | Contents ready, not released |
| [`research-tools`](plugins/research-tools/README.md) | A read-only research agent | — | Contents ready, not released |
| [`architecture-review`](plugins/architecture-review/README.md) | A read-only architecture reviewer | `engineering-standards` | Agent ready, evals planned, not released |
| [`sdd-engineering`](plugins/sdd-engineering/README.md) | The workflow: spec → plan → code → tests → review → retrospective | `engineering-standards`, `research-tools`; `architecture-review` (planned) | Scripts and guard hook ready, agents and skills planned, not released |

"Contents ready" means that you can try the plugin from a clone, as shown [below](#work-on-the-plugins). The components are extracted from the [DevDigest](https://github.com/Brodja/dev-digest) project and made independent of it.

## Install

After the first release:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
```

`--scope project` turns the plugin on for one repository. Its dependencies are installed with it.

## Work on the plugins

You need Git, Node.js 20 or later and Claude Code. There is nothing to install: the checks use only Node.js.

```bash
npm test
npm run validate
claude plugin validate . --strict
claude --plugin-dir ./plugins
```

The last command starts a session with all four plugins loaded from this folder.

## Documents

| Document | What it answers |
|----------|-----------------|
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to prepare a pull request |
| [docs/PLUGIN-GUIDELINES.md](docs/PLUGIN-GUIDELINES.md) | How to write a plugin, an agent, a skill or a hook here |
| [docs/RELEASES.md](docs/RELEASES.md) | Versions, tags, updates and going back |
| [docs/SECURITY.md](docs/SECURITY.md) | What is not allowed, and what to do after a dangerous release |
| [docs/PLUGINS-SPEC.md](docs/PLUGINS-SPEC.md) | What goes into each plugin and why |
| [docs/DEPENDENCY-GRAPH.md](docs/DEPENDENCY-GRAPH.md) | Who depends on whom, and the release order |

Planned, not here yet: a catalog site with its specification, a cost baseline, release scripts, the `stable` channel.

## Licence

[MIT](LICENSE). External skills keep their own licences: [THIRD_PARTY_NOTICES.md](plugins/engineering-standards/THIRD_PARTY_NOTICES.md) of `engineering-standards`.
