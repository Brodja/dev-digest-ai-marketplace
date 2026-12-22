# Contributing

Everything you need to prepare a pull request is on this page. If something is missing, that is a bug in this page: fix it in the same pull request.

## Where things live

| Path | What it is |
|------|------------|
| `.claude-plugin/marketplace.json` | The catalog: a name and a folder for every plugin, no versions |
| `plugins/<name>/.claude-plugin/plugin.json` | The manifest: version, description, dependencies |
| `plugins/<name>/agents/<agent>.md` | An agent; the file name equals its `name` |
| `plugins/<name>/skills/<skill>/SKILL.md` | A skill; the folder name equals its `name` |
| `plugins/<name>/hooks/hooks.json` | Hooks of the plugin |
| `plugins/<name>/evals/<case>/` | Behaviour tests for `claude plugin eval` |
| `plugins/<name>/README.md`, `CHANGELOG.md`, `COMPATIBILITY.md` | Required documents of every plugin |
| `scripts/validate-marketplace.mjs` | Our checks on top of `claude plugin validate` |
| `scripts/cost-report.mjs` | Tokens, cost, time and pass rate of eval runs, per agent |
| `scripts/build-index.mjs` | Builds the data of the catalog site from the files above |
| `scripts/release.mjs`, `scripts/stable.mjs` | Release a plugin, move the stable channel; for the owner, see [RELEASES.md](docs/RELEASES.md) |
| `site/` | The catalog site: React, TypeScript, Vite; every interface text in `site/src/i18n/en.ts` |
| `tests/` | Tests of the repository scripts; they are not installed with a plugin |
| `plugins/<name>/THIRD_PARTY_NOTICES.md` | Source, licence and our changes for every external skill of this plugin |
| `docs/` | Rules and design; start with [PLUGIN-GUIDELINES.md](docs/PLUGIN-GUIDELINES.md) |

## Change an existing plugin

1. Create a branch from `main`.
2. Edit the files in `plugins/<name>/`.
3. If the current version is already released (the tag `<name>--v<version>` exists), raise `version` in `plugin.json`. Users get nothing until the
   version changes. How to choose the number: [RELEASES.md](docs/RELEASES.md#versions).
4. Add a line to the plugin's `CHANGELOG.md` under that version. Update its README and `COMPATIBILITY.md` if the behaviour or the requirements changed.
5. Run the [checks](#checks), try the change in a session, open the pull request and fill in the checklist.

## Add a plugin

1. Check that no existing plugin fits: one plugin has one purpose and one owner.
2. Create `plugins/<name>/` with the manifest and the three documents. Copy them from the plugin closest to yours. The name is permanent: users install by it.
3. Add `{ "name": "<name>", "source": "./plugins/<name>" }` to the catalog, a line to `CODEOWNERS` and a row to the README.
4. Continue with steps 4–5 above.

## Manifest fields

| Field | Required | Rule |
|-------|----------|------|
| `name` | yes | Kebab-case, equal to the folder and the catalog entry; never changed after a release |
| `version` | yes | `MAJOR.MINOR.PATCH`; written only here, never in the catalog |
| `description` | yes | One sentence for a person choosing a plugin |
| `author.name`, `license`, `repository` | yes | `license` is `MIT`; `repository` is a string |
| `homepage`, `keywords` | no | Used in listings |
| `dependencies` | when needed | See below |
| `metadata.ownSkills` | when the plugin has skills written here | List of those skills; every other skill needs a licence notice |

Never put a credential into a manifest.

## Dependencies

- Declare one only when an agent, skill or script uses a component of that plugin, and add both in the same pull request.
- Always give a range: `{ "name": "engineering-standards", "version": "^1.0.0" }`. A range accepts new minor versions and excludes the next major one.
- Refer to the component by its full name, `<plugin>:<component>`. A bare name or a path into another plugin does not work after installation.
- No cycles. A plugin that others depend on is [released first](docs/RELEASES.md#release-order).

## External skills

Copy a skill only if its author's repository has a licence that allows it. Record it in `THIRD_PARTY_NOTICES.md` of the plugin
that contains it, for example [the one of engineering-standards](plugins/engineering-standards/THIRD_PARTY_NOTICES.md). Only the plugin folder is
installed, so a file in the root of the repository would not reach the user:

```markdown
## engineering-standards:<skill>

- Source: https://github.com/<owner>/<repository>
- Licence: MIT
- Copyright: Copyright (c) <year> <holder>
- Changes: <what we changed in the text, or leave the line out>
```

Commit the unchanged copy first and our changes separately, so that the difference stays visible.

## Checks

```bash
npm test                                         # tests of the scripts
npm run validate                                 # our rules
claude plugin validate . --strict                # the catalog
claude plugin validate ./plugins/<name> --strict # every plugin you touched
claude --plugin-dir ./plugins                    # a session with your version of the plugins
```

CI runs the first four for every pull request in `validate`, and builds the catalog site in a separate job, `site-build`. A problem of
`npm run validate` looks like this:

```text
file:line — what is wrong — how to fix it [check number]
```

The numbers are explained in [PLUGINS-SPEC.md](docs/PLUGINS-SPEC.md#11-our-validator). When you add a rule to the validator, add one valid and one
broken example to `tests/validate-marketplace.test.mjs`.

## Evals

Evals start real sessions with paid model calls and check what the agents and skills do. Run those of a plugin after you change its agents, skills or
descriptions, from the root of the repository:

```bash
claude plugin eval ./plugins --eval-dir research-tools/evals --trust-plugin --scaffold --max-cost-usd 2 --no-publish --allow-tools Write Edit
```

- **The target is `./plugins`, not one plugin.** The cases load the plugins they depend on, and Claude Code refuses a folder outside the target.
- `--scaffold` copies the fixture project into the empty workspace. `--allow-tools Write Edit` lets a case write files there; keep it last.
- While you write a case, add `--runs 1 --ablation none --case <name>`. Without them every case runs three times with the plugin and three times without
  it, and the report shows the difference.
- Add `--keep-temp --output-dir <folder outside the repository>` when you want tokens per agent, then run `node scripts/cost-report.mjs <that folder>`.
  The kept folders `claude-eval-*` in the temporary folder of your system hold full transcripts: delete them afterwards and never commit them.
- Agents run on the models of their frontmatter, also when a case only checks who gets the request; `CLAUDE_CODE_SUBAGENT_MODEL` had no effect here.

| What | Estimated cost |
|------|----------------|
| All cases except the cost scenario, one run each, with the plugin | about $2.30; $1.10 of it are the two cases with the tag `requirements` |
| The same, with and without the plugin | about $2.90, plus the two `requirements` cases without the plugin, which were not measured |
| The cost scenario `spec-and-plan`, one run | about $1.10 |

**Why CI does not run them:** they need a Claude account and cost money for every push; a pull request from a fork must not get that access; and the answer
of a model varies, so one red run is a reason to look, not to block. Results are ignored by git (`evals/results/`). The measured numbers are in
[COST-BASELINE.md](docs/COST-BASELINE.md), the rules for writing a case in [PLUGIN-GUIDELINES.md](docs/PLUGIN-GUIDELINES.md#evals).

## The catalog site

The site shows what the repository holds; nobody edits its data by hand. Rules: [SITE-SPEC.md](docs/SITE-SPEC.md).

| Rebuilt by itself after a merge to `main` or a release tag | Needs a person |
|-------------------------------------------|----------------|
| Plugins, versions, owners, licences, keywords and dependencies from `plugin.json` | A plugin missing from `marketplace.json` is missing from the site too |
| Skills, agents, commands and `hooks/hooks.json` in their default folders, with their frontmatter | Components in other folders, or listed only in `plugin.json`, are not indexed yet |
| README, `COMPATIBILITY.md` and `CHANGELOG.md`, rendered | A changelog section is read only when its heading starts with the version: `## 1.1.0 — 2026-12-30` |
| "Released" once the tag `<name>--v<version>` exists: `pages-on-tag.yml` starts the build after a tag | — |
| Search index, counts and the What's new feed | Interface texts: `site/src/i18n/en.ts`; the plugin table in the root README and `CODEOWNERS` |

Generated files (`site/public/*.json`, `site/public/bodies/`) and `site/dist/` are not committed. To see a change of a plugin on the site
before you open the pull request:

```bash
npm run build:index
npm --prefix site run dev
```

When you change the site itself, run `npm --prefix site run typecheck`, `npm --prefix site test` and `npm --prefix site run build`. Keep every text
of the interface in `en.ts`, and pass every Markdown through `site/src/lib/markdown.ts`: it is the only place that sanitises it.

## Pull request checklist

- [ ] One purpose per pull request; the description says what changes for the user
- [ ] All [checks](#checks) pass, and I tried the change in a session
- [ ] I ran the [evals](#evals) of every plugin whose agents, skills or descriptions changed, and give the result
- [ ] Version and `CHANGELOG.md` are updated if the plugin was already released
- [ ] README, `COMPATIBILITY.md` and dependencies match the behaviour
- [ ] New tools, hooks or network access are named in the description, with the reason
- [ ] External skills have a licence notice
- [ ] English only; no secrets and no absolute paths ([SECURITY.md](docs/SECURITY.md))

The owner from `CODEOWNERS` reviews the pull request. Merging does not release anything: a release is a [separate step](docs/RELEASES.md).
