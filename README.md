# dev-digest-ai-marketplace

A marketplace of Claude Code plugins for spec-driven development. **Status: released.** Versions: [catalog](https://brodja.github.io/dev-digest-ai-marketplace/#/whats-new).

| Plugin | Purpose | Depends on | Status |
|--------|---------|------------|--------|
| [`engineering-standards`](plugins/engineering-standards/README.md) | Ten shared engineering skills | — | Released |
| [`research-tools`](plugins/research-tools/README.md) | A read-only research agent | — | Released |
| [`architecture-review`](plugins/architecture-review/README.md) | A read-only architecture reviewer | `engineering-standards` | Released |
| [`sdd-engineering`](plugins/sdd-engineering/README.md) | The workflow: spec → plan → code → tests → review → retrospective | `engineering-standards`, `research-tools`, `architecture-review` | Released |

The components are extracted from the [DevDigest](https://github.com/Brodja/dev-digest) project and made independent of it.

**Catalog:** <https://brodja.github.io/dev-digest-ai-marketplace/>. There you can search every plugin, skill, agent and hook, read their documents, check
the dependencies and copy the install commands ([how it works](docs/SITE-SPEC.md)).

## Install

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace
claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
```

`--scope project` turns the plugin on for one repository. Its dependencies are installed with it.

Already installed? [How to update, with the example 1.0.0 → 1.1.0](docs/RELEASES.md#example-from-100-to-110). `sdd-engineering` 1.1.0 adds one rule: a spec is
not finished while a mandatory requirement has no acceptance criterion.

To stay on a release that has proved itself, not always the latest, use the [stable channel](docs/RELEASES.md#stable-channel). It is also the way
[back to 1.0.0](docs/RELEASES.md#going-back-to-100).

## Work on the plugins

You need Git, Node.js 20 or later and Claude Code. There is nothing to install: the checks use only Node.js.

```bash
npm test
npm run validate
claude plugin validate . --strict
claude --plugin-dir ./plugins
```

The last command starts a session with all four plugins loaded from this folder. Behaviour tests with paid model calls are described in
[CONTRIBUTING.md](CONTRIBUTING.md#evals).

## Work on the catalog site

The site in `site/` needs Node.js 22.22 or 24.15 or later. Its data is generated from the plugins and is not committed:

```bash
npm run build:index             # site/public/index.json, releases.json, stats.json and bodies/
npm --prefix site ci
npm --prefix site run dev       # development server, http://localhost:5173
npm --prefix site test
npm --prefix site run build     # site/dist/
npm --prefix site run preview   # serves site/dist/, http://localhost:4173
```

Run `npm run build:index` again after you change a plugin. The pages and the search are described in [docs/SITE-SPEC.md](docs/SITE-SPEC.md).

## Documents

| Document | What it answers |
|----------|-----------------|
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to prepare a pull request |
| [docs/PLUGIN-GUIDELINES.md](docs/PLUGIN-GUIDELINES.md) | How to write a plugin, an agent, a skill or a hook here |
| [docs/RELEASES.md](docs/RELEASES.md) | Versions, how to release, updates, the stable channel and going back |
| [docs/COST-BASELINE.md](docs/COST-BASELINE.md) | What the evals and one workflow cost, before and after the first optimisation |
| [docs/SECURITY.md](docs/SECURITY.md) | What is not allowed, and what to do after a dangerous release |
| [docs/PLUGINS-SPEC.md](docs/PLUGINS-SPEC.md) | What goes into each plugin and why |
| [docs/DEPENDENCY-GRAPH.md](docs/DEPENDENCY-GRAPH.md) | Who depends on whom, and the release order |
| [docs/SITE-SPEC.md](docs/SITE-SPEC.md) | What the catalog site shows, where its data comes from, and what is left for later |

## Licence

[MIT](LICENSE). External skills keep their own licences: [THIRD_PARTY_NOTICES.md](plugins/engineering-standards/THIRD_PARTY_NOTICES.md) of `engineering-standards`.
