# Catalog site spec — version 1

A static catalog of this marketplace on GitHub Pages. It helps people find a plugin, skill, agent or hook, read its documents, check its dependencies
and copy the install command. Installing stays in the CLI. This spec was written before the code and accepted on 2026-12-22.

The **Status** columns say *Done* for what the first version contains, built and checked on 2026-12-22, and *Deferred* for what it
leaves out.

## 1. Scope

| In v1 | Out, and why |
|-------|--------------|
| Search over every plugin and component, with results as cards | A backend of any kind: GitHub Pages only serves files |
| A page for each plugin and each component | Ratings, comments and download counters: they need a backend and accounts |
| A release feed built from the changelogs and git tags | Analytics, cookies, external fonts and CDNs: no request leaves the site unless the user clicks a link |
| A getting-started page with the CLI commands | Editing from the site: changes still go through the repository and pull requests |

- **Only real data.** Every value comes from a file in this repository or from a git tag. There are no sample plugins and no placeholder numbers.
  A missing value is shown as missing.
- **The manifest wins.** Version and dependencies come from `plugin.json`. Neither a changelog nor a README can override them.
- **Markdown is untrusted.** Repository text is shown only after `marked` and DOMPurify (§7).

## 2. Architecture

```text
.claude-plugin/marketplace.json ─┐
plugins/<name>/**                ├─▶ scripts/build-index.mjs ─▶ site/public/{index,releases,stats}.json + bodies/
git tags <name>--v<version>      ┘                                          │
                                         site/ (React, TypeScript, Vite) ◀──┘ ─▶ site/dist/ ─▶ GitHub Pages
```

- `scripts/build-index.mjs` uses only Node.js built-ins. It uses no network and writes no timestamps, so the same commit and tags give the same bytes.
  It deletes `bodies/` before writing.
- The site is one page with hash routing and `base: './'`, so it works under any Pages path without rewrites.
- Generated files and `site/dist/` are listed in `.gitignore`, and CI rebuilds them on every run.

## 3. Routes

| Route | Screen | Status |
|-------|--------|--------|
| `#/` | Search box, counts, plugin cards, latest changelog entries | Done |
| `#/search?q=<text>&kind=<kind>` | Results as cards, a kind filter, the state kept in the URL | Done |
| `#/plugin/<name>` | Plugin page (§6) | Done |
| `#/artifact/<plugin>:<component>` | Page of a skill, agent, hook or command (§6) | Done |
| `#/whats-new` | Every changelog entry, newest first, with its release status | Done |
| `#/getting-started` | Add the marketplace, install, update, remove; the stable channel | Done |
| Any other route | "Not found", with a link home | Done |
| Dependency graph, curated collections, command palette | — | Deferred |

The id of a component is `<plugin>:<component>`, the name Claude Code itself uses. For a hooks file the component is the file stem
(`sdd-engineering:hooks`). If two components of one plugin share a name, `build-index` stops with an error.

## 4. Index

**`index.json`** has four top-level fields: `schema` (1), `marketplace`, `plugins` and `artifacts`. `marketplace` holds the name, description and owner
from `marketplace.json`, the repository URL from the root `package.json`, the branch used for links (`main`), and the commands that add the marketplace:
`add` for the default channel, `stable` (with its catalog `name`) for the [stable one](RELEASES.md#stable-channel).

| Plugin field | Source |
|--------------|--------|
| `name`, `description`, `version`, `license`, `keywords`, `homepage`, `author` | `plugin.json`; the page calls `author` the owner |
| `dependencies`: `name`, `range`, `version`, `satisfied` | `plugin.json`; `version` comes from the dependency's own manifest, and `satisfied` uses the validator's range check |
| `dependents` | Reverse of the dependencies |
| `components`: `skills`, `agents`, `hooks`, `commands` (ids) | `skills/*/SKILL.md`, `agents/*.md`, `hooks/hooks.json`, `commands/*.md` |
| `release`: `tag`, `date`, or `null` | Git tag `<name>--v<version>` for the current version; `null` means "not released yet" |
| `docs`: `readme`, `changelog`, `compatibility` | Paths under `bodies/`, or `null` when the file is missing |
| `install`: `cli`, `session` | Built from the marketplace name: `claude plugin install …` and `/plugin install …` |
| `source`, `text` | The plugin folder, and its README as plain text for search |

| Component field | Source |
|-----------------|--------|
| `id`, `kind`, `name`, `plugin`, `description` | Frontmatter. `name` falls back to the file or folder name. Folded YAML (`>`, `\|`) is read as text |
| `source`, `body` | The file in the repository, and its copy under `bodies/` without frontmatter |
| `invoke` | `/<plugin>:<skill>`, `claude --agent <plugin>:<agent>`, `/<plugin>:<command>` |
| Agent: `model`, `tools`, `disallowedTools`, `skills` | Frontmatter |
| Skill or command: `argumentHint`, `manualOnly`, `keywords`, `files` | `argument-hint`, `disable-model-invocation`, `metadata.tags`, and the other files of the skill folder |
| Hook: `events` (`event`, `matcher`, `commands`) | `hooks.json`; the description comes from its `description` field |
| `text` | The body as plain text, for search |

**`releases.json`** has one entry for each `## <version>` section of every `CHANGELOG.md`: `plugin`, `version`, `label` (the text after the version,
such as "unreleased"), `date`, `tag`, `summary` and `body`. `date` comes from the tag, otherwise from an ISO date in the heading, otherwise it is `null`.
`tag` is set only when the tag exists. `summary` is the first list item or paragraph as plain text; sub-headings such as `### Added` are skipped.
`body` is the Markdown of the section. Entries without a date come first, then the rest from newest to oldest, then by plugin name.

**`stats.json`** holds counts: plugins, released plugins, skills, agents, hooks, commands and dependency edges.

**`bodies/`** holds `<plugin>/README.md`, `CHANGELOG.md`, `COMPATIBILITY.md` and `<plugin>/<kind>s/<name>.md`. The site loads them only when a page
needs them.

Not indexed: the reference files of skills (they are only listed, with links), scripts, evals, tests and `docs/`. Plugins whose catalog source is not
a folder of this repository are listed with their catalog fields only (Deferred: reading them would need the network).

## 5. Search

- MiniSearch runs in the browser and builds its index from `index.json` once.
- Every plugin and component is a document. Fields and boosts: `name` ×4 (hyphens split, so `run-plan` gives run and plan), `keywords` ×3,
  `description` ×2 and `text` ×1. `text` is the README for a plugin, `SKILL.md` for a skill, the prompt for an agent, and the description, matchers and
  scripts for a hook.
- Terms match by prefix, and terms of four or more letters also match fuzzily. Any term can match, and results are ranked by score.
  Filler words ("I need a … for") are dropped. A kind word (`skill`, `agents`, `hook` …) is not searched for: it ranks that kind higher, so
  "a skill for zod" puts the skill above the plugin that contains it.
- After the search the results can be filtered by kind (all, plugin, skill, agent, hook, command), with a count for each.
- The query and the kind are kept in the URL. An empty query lists everything: plugins first, then components by name.
- A card shows the kind, the name, the plugin (for a component) or the version (for a plugin), a description clamped to three lines with the matched
  terms marked, and the keywords. The whole card is a single link.

## 6. Pages

**Plugin.** The page shows:

- The name, the version from the manifest, the release status (the tag and its date, or "not released yet") and the description.
- The owner, licence, keywords, and a link to the folder on GitHub.
- The install commands, for the CLI and for a session, each with a Copy button. Copy writes the exact command shown, and the result is announced
  through `aria-live`.
- The dependencies: a link to each one's page, with the range from the manifest and that plugin's current version. A range that is not satisfied is
  marked. Below them comes the list of plugins that depend on this one.
- The contents: skills, agents, hooks and commands, each with its description and a link to its page.
- README, Compatibility and Changelog as tabs, each rendered as Markdown.

**Component.** The page shows:

- A link back to the plugin, then the kind, name and description.
- How to call the component, and its plugin's install command, both with Copy.
- For an agent: model, tools, disallowed tools, and the preloaded skills as links.
- For a skill: the argument hint, "starts only when you type it", and the reference files as GitHub links.
- For a hook: a table of events, matchers and commands.
- The body, rendered.

**What's new** shows each entry with a link to its plugin, the version, the status, the date and the rendered section. The home page shows the first
five, each with its summary.

**Getting started** shows the commands built from the index: add the marketplace, install a plugin, the three update steps of
[RELEASES.md](RELEASES.md), and remove. A section of its own has the commands of the stable channel, in the order that also brings a user back from the latest
version. It links to RELEASES.md for the details.

## 7. Markdown and links

- `marked` (GFM) renders the Markdown, and DOMPurify then sanitises it: no scripts, no event-handler attributes, no `javascript:` or `data:` links,
  no forms and no `style`. A test proves this.
- A relative link is resolved against the folder of its file and opens that file on GitHub (`blob/main/…`). A relative image loads from the raw file.
  An in-page anchor (`#section`) scrolls the page and does not change the route; headings get ids with the prefix `md-`.
- An external link opens in a new tab with `rel="noopener noreferrer"`.
- A Mermaid block is shown as code. Drawn diagrams are Deferred, because the library would be most of the bundle.
- The built page has a Content-Security-Policy meta tag: scripts, styles and data come only from the site itself.

## 8. Interface

- The dark theme is the default. A toggle switches to light, and the choice is kept in `localStorage` and applied before the first paint.
- All interface text lives in `site/src/i18n/en.ts`, and components hold none. Repository content is shown as it is.
- Keyboard: a skip link, Tab reaches every control, the focus ring is always visible, `/` focuses search, arrow keys move between tabs, and focus
  moves to the page heading after navigation.
- The layout is responsive down to 320 px: card grids collapse to one column.
- The site uses the system font stack. There are no external fonts, CDNs, analytics or cookies.

## 9. Build and CI

```bash
npm run build:index                 # site/public/{index,releases,stats}.json and bodies/
npm --prefix site ci
npm --prefix site run dev           # development server
npm --prefix site run build         # site/dist/
npm --prefix site run preview       # serves site/dist/
```

| Workflow | When | What |
|----------|------|------|
| `validate.yml` | Pull request, push to `main` or `stable` | The marketplace checks. Its `npm test` also runs the tests of `build-index` |
| `site.yml`, job `site-build` | Pull request | `build:index`, `npm ci`, type check, site tests, `vite build`. No deploy |
| `pages.yml` | Push to `main`, manual | The same build, then `configure-pages`, `upload-pages-artifact` and `deploy-pages` with minimal permissions |
| `pages-on-tag.yml` | Push of a tag `*--v*` | Starts `pages.yml` on `main`; its only permission is `actions: write` |

`pages.yml` checks out the full history so that the tags are present. The environment `github-pages` accepts deployments from `main` only, so a tag does not
deploy by itself: `pages-on-tag.yml` starts the run on `main`. The repository setting **Pages → Source** must be "GitHub Actions".

## 10. Status

| Feature | Status |
|---------|--------|
| `build-index` with tests: fields of §4, deterministic output, tags | Done |
| Search, cards, kind filter, URL state | Done |
| Plugin, component, What's new, Getting started and Not found pages | Done |
| Sanitised Markdown, GitHub links, in-page anchors, CSP | Done |
| Dark and light themes, one strings file, keyboard support, responsive layout | Done |
| `site.yml`, `pages.yml` and `pages-on-tag.yml` | Done |
| Dependency graph, collections, command palette, RSS or JSON feed | Deferred |
| Mermaid diagrams, syntax highlighting | Deferred |
| Components from `plugin.json` paths, MCP and LSP servers, output styles | Deferred: no plugin here uses them |
| Semantic search | Deferred: it needs embeddings built in CI, or a model in the browser |

## 11. Mistakes this spec rules out

- Dependencies rendered as list positions (`0 1 2`) instead of names and ranges.
- Compatibility text shown as raw Markdown in a badge.
- A folded YAML description shown as the single character `>`.
- A changelog sub-heading (`### Changed`) used as a summary.
- Invented example plugins presented as real ones.
