# Releases

What is released now: `node scripts/release.mjs`, or the [catalog site](https://brodja.github.io/dev-digest-ai-marketplace/).

## Versions

[SemVer](https://semver.org/), separately for each plugin. The version lives only in `plugins/<name>/.claude-plugin/plugin.json`.

| Part | Raise it when | Example |
|------|---------------|---------|
| MAJOR | Something a user relies on stops working | An agent or skill is renamed or removed, the plan format changes, a new tool or permission is required |
| MINOR | New behaviour, the old one still works | A new skill, a new rule in an agent |
| PATCH | A correction without new behaviour | A broken path, a typo |

Users receive a change only when the version changes. A released version is frozen: the validator compares the whole plugin folder with its tag. The README,
the changelog and `COMPATIBILITY.md` are in that folder, so a typo there also needs a new PATCH version. Read them once more before the tag.

`sdd-engineering` 1.0.0 went through a cost baseline, one optimisation and a quality gate before its tag: [COST-BASELINE.md](COST-BASELINE.md).

## Release order

Dependencies first, because a version range is resolved through their tags:
`engineering-standards` and `research-tools` → `architecture-review` → `sdd-engineering`.
Only plugins that changed get a new version and a tag.

1. Run the [evals](../CONTRIBUTING.md#evals) of the plugin: CI does not run them. Every case must pass; a red one is fixed or explained in the pull request.
2. Raise the version, give its section in `CHANGELOG.md` the date (`## 1.1.0 — 2026-12-30`), open a pull request, merge it.
3. Take the merged commit and look at the state of all plugins:

   ```bash
   git switch main
   git pull --ff-only
   node scripts/release.mjs
   ```

4. For each plugin that is ready, in the order of the list: check, look at CI, release.

   ```bash
   node scripts/release.mjs engineering-standards          # checks, changes nothing
   node scripts/release.mjs engineering-standards --push   # the same checks, then the tag on origin
   ```

5. Install it in another project. No entry may have `errors`:

   ```bash
   claude plugin install sdd-engineering@dev-digest-ai-marketplace --scope project
   claude plugin list --json
   ```

The catalog site rebuilds itself after a tag: `pages-on-tag.yml` starts `pages.yml` on `main`.

`release.mjs` refuses unless all of this is true:

- the branch is `main`, the working tree is clean, and the commit is the one `main` has on origin;
- the changelog has a section for the version, with a date;
- our validator and `claude plugin validate --strict` pass, for the catalog and for the plugin;
- every dependency has a tag on origin that its range accepts;
- the tag of this version does not exist, neither here nor on origin.

**It does not know the state of CI.** It prints the commit: open its checks and see that `validate` is green before you add `--push`.

The tag itself is made by `claude plugin tag`: `<name>--v<version>`, with **two** hyphens before `v`. A range is resolved only through tags of this form. If
the tag was created but the push failed, nobody has it yet: delete the local one with `git tag -d <tag>` and run the script again.

Never move, delete or reuse a tag that is on origin. A mistake in a release is corrected with the next version.

## How an update reaches a user

Three separate steps; skipping one looks like "the update does not work".

| Step | What changes | Command |
|------|--------------|---------|
| 1. Catalog | The local copy of this repository | `claude plugin marketplace update dev-digest-ai-marketplace` |
| 2. Plugin | The installed files, if the version is different | `claude plugin update sdd-engineering@dev-digest-ai-marketplace` |
| 3. Session | What the running session uses | `/reload-plugins`, or a new session |

`claude plugin update` with the full name also does step 1, unless the catalog was refreshed less than 30 seconds ago. Auto-update is off by default for this
marketplace; a user turns it on under `/plugin` → Marketplaces. It starts up to ten minutes after the first message of a session, and step 3 is still needed.

### Example: from 1.0.0 to 1.1.0

`sdd-engineering` 1.1.0 adds one rule: `spec-creator` does not finish a spec while a mandatory requirement has no acceptance criterion
([changelog](../plugins/sdd-engineering/CHANGELOG.md)). The other three plugins stay at 1.0.0. After its tag is on origin, in a project with the default channel:

```bash
claude plugin marketplace update dev-digest-ai-marketplace
claude plugin update sdd-engineering@dev-digest-ai-marketplace --scope project
claude plugin list --json    # sdd-engineering 1.1.0, the three others 1.0.0, no entry has "errors"
```

Then run `/reload-plugins`, or start a new session.

- **Nothing to migrate.** Specs and plans written with 1.0.0 are planned and run as before, although they have no table *Requirements coverage*.
- **What a user notices:** a new spec has that table, and an approval given in advance does not cover a mandatory requirement that nobody can check. Then the
  spec stays `draft`, and the answer says which requirement it is and what is missing. Claude Code asks you before anybody but `spec-creator` takes that open
  question out of the spec; in `claude -p`, where nobody can answer, the change is refused.
- **Users of `stable`** keep 1.0.0 until the maintainer [moves the channel](#move-the-channel).
- **Back to 1.0.0:** [the steps below](#going-back-to-100), while `stable` holds it. A spec with the new table also works there: 1.0.0 reads the same marker.

## Stable channel

The default channel, `main`, always offers the latest release. The stable channel offers a release that has proved itself. It is a second marketplace,
`dev-digest-ai-marketplace-stable`, on the branch `stable` of this repository:

```bash
claude plugin marketplace add Brodja/dev-digest-ai-marketplace#stable
claude plugin install sdd-engineering@dev-digest-ai-marketplace-stable --scope project
```

If the plugin is already installed from the default channel, uninstall it there first: [Going back to 1.0.0](#going-back-to-100).

The branch holds the files of a released commit. Only `.claude-plugin/marketplace.json` differs, in `name` and `description`: a user cannot add two
marketplaces with one name.

### Move the channel

For the maintainer, after a release has proved itself:

```bash
node scripts/stable.mjs sdd-engineering--v1.0.0          # shows the difference, changes nothing
node scripts/stable.mjs sdd-engineering--v1.0.0 --push   # one new commit on stable
```

- Give the tag of the plugin that was released last: its commit has the released folders of the others too.
- The script refuses a tag that is not on origin, and a commit where the folder of any plugin differs from the tag of its version.
- It works from any branch and does not touch your working tree.
- `validate` also runs on `stable`: see that it is green after the push.
- To move back, give the older tag. That is a new commit on top, never a force push. Users get the older version with the same
  [three steps](#how-an-update-reaches-a-user), with the name of the stable catalog.
- Do not commit to `stable` by hand and do not merge it into `main`. The one exception is in [SECURITY.md](SECURITY.md#after-a-dangerous-release).

**Dependencies do not wait for the channel.** Their ranges are resolved through the tags of the whole repository, not of the branch. When
`engineering-standards` 1.1.0 is released, users of `stable` get it together with `sdd-engineering` 1.0.0. So before you release a new version of a
dependency, run the evals of the `sdd-engineering` that is on `stable` with it as well.

## Going back to 1.0.0

Claude Code has no command `claude plugin rollback`. A user returns by switching to the stable channel, while it holds 1.0.0:

1. See what is installed, and in which scope. The steps below are for the scope `project`:

   ```bash
   claude plugin list
   ```

2. Uninstall the latest version. `--prune` also removes the dependencies that were installed with it:

   ```bash
   claude plugin uninstall sdd-engineering@dev-digest-ai-marketplace --scope project --prune -y
   ```

   Do not skip this: when two enabled plugins have the same name, the hooks of one of them do not run.
3. Add the stable channel, once per machine, and install from it:

   ```bash
   claude plugin marketplace add Brodja/dev-digest-ai-marketplace#stable
   claude plugin install sdd-engineering@dev-digest-ai-marketplace-stable --scope project
   ```

4. Check: `sdd-engineering@dev-digest-ai-marketplace-stable` has the version 1.0.0, and no entry has `errors`:

   ```bash
   claude plugin list --json
   ```

5. Run `/reload-plugins`, or start a new session.

Specs, plans, `.run-plan/` and the ledger stay: they are files of your project, and the plugins keep no data of their own. If your settings allow reading
`~/.claude/plugins/cache/dev-digest-ai-marketplace/**`, add the same rule for `dev-digest-ai-marketplace-stable`.

To return to the latest version, do steps 2–5 with the two names exchanged. The default channel is already added, so step 3 is only the installation.

For the maintainer: do not lower the version on `main`. Publish a higher version that removes the bad change. If the release is dangerous, start with
[SECURITY.md](SECURITY.md#after-a-dangerous-release).
